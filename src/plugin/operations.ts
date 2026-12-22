import type { FeatureInput, FeatureOutput } from "openclaw/plugin-sdk/feature-contract";
import type { ImportSummary } from "../engine/ledger.js";
import type { ClawbackContract } from "./contract.js";
import { ClawbackError, type Caller, type ChatTarget, type ClawbackService, type Delivery } from "./service.js";

// The contract's operations, mapped onto the service. OpenClaw (tools, page
// actions) and the standalone web dashboard both run exactly this code; only
// the way they find the caller and the chat differs.

export type OperationName = keyof ClawbackContract["operations"] & string;
export type OpInput<K extends OperationName> = FeatureInput<ClawbackContract, K>;
export type OpOutput<K extends OperationName> = FeatureOutput<ClawbackContract, K>;

export interface OperationContext {
  /** Who is acting. `asMember` is the page's "acting as" choice, if any. */
  caller(asMember?: string | null): Caller;
  /** The chat a request came from, used to bind the family chat at setup. */
  chat(): ChatTarget | undefined;
  /** Page requests may see statement text in import results; agent tools never do. */
  fromPage: boolean;
}

export type Operations = { [K in OperationName]: (input: OpInput<K>, ctx: OperationContext) => Promise<OpOutput<K>> };

export function slug(text: string): string {
  const s = text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 24);
  return /^[a-z]/u.test(s) ? s : `m-${s}`.slice(0, 24);
}

export function postedNote(d: Delivery, what: string): string {
  if (d.posted > 0) return `ClawBack posted ${what} in the family chat (${d.posted} message${d.posted === 1 ? "" : "s"}). Reply with one short line; don't repeat their numbers.`;
  if (d.messages.length) return `No family chat is bound yet, so here is ${what}:\n${d.messages.join("\n\n")}`;
  return "Nothing to post.";
}

/** The agent gets instructions about what was posted; the page gets a plain sentence. */
function deliveryNote(ctx: OperationContext, d: Delivery, what: string): string {
  if (!ctx.fromPage) return postedNote(d, what);
  return d.posted > 0 ? `Posted in the family chat.` : "";
}

const join = (...parts: string[]) => parts.filter(Boolean).join(" ");

function importResult(summary: ImportSummary, delivery: Delivery, ctx: OperationContext): OpOutput<"import_statement"> {
  const fromPage = ctx.fromPage;
  const note = summary.needsDateOrder
    ? fromPage
      ? summary.needsDateOrder.message
      : `Ask the family: ${summary.needsDateOrder.message} Then import again with dayFirst.`
    : !summary.ok
      ? (summary.error ?? "That file couldn't be read.")
      : fromPage
        ? join(`Imported ${summary.added} new rows from ${summary.file}.`, deliveryNote(ctx, delivery, ""))
        : postedNote(delivery, "the import summary and its questions");
  return {
    ok: summary.ok,
    file: summary.file,
    account: summary.accountLabel,
    rowsRead: summary.rowsRead,
    added: summary.added,
    duplicates: summary.duplicates,
    rejected: summary.rejected.length,
    rejectedRows: summary.rejected.slice(0, 50).map((r) => ({ line: r.line, reason: r.reason, ...(fromPage ? { raw: r.raw.slice(0, 300) } : {}) })),
    newSubscriptions: summary.newSubscriptionIds.length,
    ...(summary.needsDateOrder ? { needsDateOrder: summary.needsDateOrder.message } : {}),
    ...(summary.error ? { error: summary.error } : {}),
    delivery,
    note,
  };
}

const baseName = (fileName: string) => fileName.split(/[\\/]/u).pop() || fileName;

export function createOperations(service: ClawbackService, opts: { demoAvailable: boolean }): Operations {
  const newAccount = async (a: { label: string; owner: string; shared?: boolean } | undefined) =>
    a ? { label: a.label, ownerId: await service.memberIdFor(a.owner), shared: a.shared ?? false } : undefined;

  return {
    setup: async (input, ctx) => {
      const used = new Set<string>();
      const members = input.members.map((m) => {
        let id = m.id ?? slug(m.name);
        for (let n = 2; used.has(id); n++) id = `${slug(m.name).slice(0, 21)}-${n}`;
        used.add(id);
        return { id, name: m.name.trim(), role: m.role ?? ("adult" as const) };
      });
      const who = (word: string) => {
        const w = word.trim().toLowerCase();
        const m = members.find((x) => x.id === w || x.name.toLowerCase() === w || x.id === slug(word));
        if (!m) throw new ClawbackError(`"${word}" isn't one of the members: ${members.map((x) => x.name).join(", ")}.`, "bad_member");
        return m.id;
      };
      const accounts = input.accounts?.map((a) => ({ id: a.id ?? slug(a.label), label: a.label.trim(), ownerId: who(a.owner), shared: a.shared ?? false }));
      const chat = input.bindThisChat === false ? undefined : ctx.chat();
      const settings = {
        ...(input.timeZone ? { timeZone: input.timeZone } : {}),
        ...(input.escalateTo ? { escalateTo: who(input.escalateTo) } : {}),
        ...(input.redactAmountsInGroup !== undefined ? { redactAmountsInGroup: input.redactAmountsInGroup } : {}),
      };
      const r = await service.setup({ members, ...(accounts ? { accounts } : {}), settings, ...(chat ? { chat } : {}) });
      const bound = r.household.chat ? `ClawBack will post in this ${r.household.chat.channel} chat.` : "No chat is bound yet: run setup from the family group to bind it.";
      return { household: r.household, note: `Set up ${r.household.members.map((m) => m.name).join(", ")}. ${bound}` };
    },

    import_statement: async (input, ctx) => {
      const account = await newAccount(input.account);
      const r = await service.importStatement({
        ref: input.file,
        ...(input.accountId ? { accountId: input.accountId } : {}),
        ...(account ? { account } : {}),
        ...(input.dayFirst !== undefined ? { dayFirst: input.dayFirst } : {}),
      });
      return importResult(r.summary, r.delivery, ctx);
    },

    upload_statement: async (input, ctx) => {
      const account = await newAccount(input.account);
      const r = await service.importStatement({
        upload: { text: input.text, fileName: baseName(input.fileName) },
        ...(input.accountId ? { accountId: input.accountId } : {}),
        ...(account ? { account } : {}),
        ...(input.dayFirst !== undefined ? { dayFirst: input.dayFirst } : {}),
      });
      return importResult(r.summary, r.delivery, ctx);
    },

    log_trial: async (input, ctx) => {
      const memberId = input.member ? await service.memberIdFor(input.member) : undefined;
      const r = await service.logTrial({
        service: input.service,
        start: input.start,
        length: input.length,
        caller: ctx.caller(),
        ...(input.price ? { price: input.price } : {}),
        ...(memberId ? { memberId } : {}),
        ...(input.receiptText ? { sourceText: input.receiptText } : {}),
      });
      return { ...r, note: join(r.note, deliveryNote(ctx, r.delivery, "the trial and its alarm")) };
    },

    name_merchant: async (input, ctx) =>
      service.nameMerchant({
        subId: input.subId,
        name: input.name,
        evidenceQuote: input.evidenceQuote,
        source: input.confirmedByFamily ? "user" : "ai-checked",
        caller: ctx.caller(),
      }),

    overview: async (input) =>
      service.overview({
        ...(input.status ? { status: input.status } : {}),
        ...(input.owner ? { ownerId: input.owner === "none" ? "none" : await service.memberIdFor(input.owner, { allowEveryone: true }) } : {}),
        ...(input.flag ? { flag: input.flag } : {}),
        ...(input.limit ? { limit: input.limit } : {}),
      }),

    details: async (input) => service.details({ subId: input.subId }),

    decide: async (input, ctx) => {
      const memberId = input.member ? await service.memberIdFor(input.member) : (input.asMember ?? undefined);
      const assigneeId = input.assignee ? await service.memberIdFor(input.assignee) : undefined;
      const caller = ctx.caller(memberId);
      if (memberId && caller.via === "chat") caller.memberId = memberId;
      const r = await service.decide({ subId: input.subId, action: input.action, caller, ...(assigneeId ? { assigneeId } : {}) });
      return { ...r, note: join(r.note, deliveryNote(ctx, r.delivery, "the outcome")) };
    },

    set_owner: async (input, ctx) => {
      const ownerId = await service.memberIdFor(input.owner, { allowEveryone: true });
      const r = await service.setOwner({ subId: input.subId, ownerId, caller: ctx.caller(input.asMember) });
      return { ...r, note: join(r.note, deliveryNote(ctx, r.delivery, "the owner")) };
    },

    checkin: async (_input, ctx) => {
      const r = await service.checkin();
      return { ...r, note: deliveryNote(ctx, r.delivery, "the weekly check-in") || "Nothing to post." };
    },

    due: async (_input, ctx) => {
      const r = await service.due();
      return { ...r, note: r.count ? deliveryNote(ctx, r.delivery, "today's alarms") : "Nothing is due today." };
    },

    status: async () => ({ ...(await service.status()), demoAvailable: opts.demoAvailable }),

    demo: async (input, ctx) => {
      if (!opts.demoAvailable && input.action !== "reset") throw new ClawbackError("Demo mode is off. Set demoMode: true in ClawBack's plugin config.", "demo_off");
      const chat = ctx.chat();
      return service.demo({
        action: input.action,
        ...(input.day ? { day: input.day } : {}),
        ...(input.memberId !== undefined ? { memberId: input.memberId } : {}),
        ...(chat ? { chat } : {}),
      });
    },
  };
}
