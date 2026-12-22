import { addDays, diffDays, formatDay } from "../engine/dates.js";
import {
  type ChatMessage,
  afterDecision,
  callbackValue,
  checkinMessage,
  dueMessage,
  flagQuestion,
  followUpQuestions,
  importSummaryMessages,
  memberFromArg,
  ownerAck,
  pageActionNote,
  parseCallback,
  verificationMessages,
} from "../engine/digest.js";
import {
  type Actor,
  type DecideAction,
  type ImportSummary,
  ClawbackError,
  createHousehold,
  decide,
  ensureAccount,
  findSub,
  importStatement,
  logTrial,
  markAsked,
  memberName,
  nameMerchant,
  openFlags,
  runDue,
  VERIFY_GRACE_DAYS,
  setDemoToday,
  setOwner,
  setupHousehold,
  todayOf,
  totals,
} from "../engine/ledger.js";
import { EVERYONE, type Account, type Household, type IsoDate, type Member, type Settings, type Subscription } from "../engine/types.js";
import { loadSampleHousehold, type SampleManifest } from "../demo.js";

// Everything ClawBack does, independent of OpenClaw. The plugin entry wires real
// storage, Telegram and files to these ports; tests use in-memory fakes.

export type ChatTarget = NonNullable<Household["chat"]>;

export interface HouseholdStore {
  load(): Promise<Household | null>;
  save(h: Household): Promise<void>;
  clear(): Promise<void>;
}

export interface ChatSender {
  send(target: ChatTarget, message: ChatMessage): Promise<void>;
}

export interface StatementFile {
  text: string;
  fileName: string;
}

export interface DemoAssets {
  manifest: SampleManifest;
  readFile(relPath: string): string;
}

export interface ServiceDeps {
  store: HouseholdStore;
  sender: ChatSender;
  /** Reads a statement the person attached or named. Never statement rows typed by the model. */
  readStatement(ref: string): Promise<StatementFile>;
  demo?: DemoAssets;
  now?: () => Date;
  log?: (message: string) => void;
}

/** Who is acting. Chat callers are told apart by their Telegram id; the page names a member. */
export interface Caller {
  via: "chat" | "page" | "system";
  telegramUserId?: string;
  memberId?: string;
}

export interface Delivery {
  /** Messages posted to the household chat. */
  posted: number;
  /** Plain text of every message, for the agent or the page when there is no chat yet. */
  messages: string[];
}

export interface Reply {
  /** Replaces the tapped message. */
  edit?: ChatMessage;
  /** Posted as a new message under it. */
  followUps: ChatMessage[];
}

export class ClawbackService {
  private readonly now: () => Date;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly deps: ServiceDeps) {
    this.now = deps.now ?? (() => new Date());
  }

  /** One change at a time: button taps, tools and the page can arrive together. */
  private serial<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work, work);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async household(): Promise<Household> {
    const h = await this.deps.store.load();
    if (!h) throw new ClawbackError("ClawBack isn't set up yet. Run clawback_setup with the household members first.", "not_set_up");
    return h;
  }

  private async deliver(h: Household, messages: ChatMessage[], post = true): Promise<Delivery> {
    const texts = messages.map((m) => m.text);
    if (!post || !h.chat || messages.length === 0) return { posted: 0, messages: texts };
    let posted = 0;
    for (const m of messages) {
      try {
        await this.deps.sender.send(h.chat, m);
        posted += 1;
      } catch (error) {
        this.deps.log?.(`clawback: could not post to ${h.chat.channel}:${h.chat.target}: ${String(error)}`);
      }
    }
    return { posted, messages: texts };
  }

  actorFor(h: Household, caller: Caller): Actor {
    if (caller.via === "system") return { memberId: null, via: "system" };
    if (caller.memberId) {
      if (!h.members.some((m) => m.id === caller.memberId)) throw new ClawbackError(`Unknown member ${caller.memberId}.`, "bad_member");
      return { memberId: caller.memberId, via: caller.via };
    }
    if (h.settings.demoMode && h.actingAs) return { memberId: h.actingAs, via: "demo-override" };
    const linked = caller.telegramUserId ? h.members.find((m) => m.telegramUserId === caller.telegramUserId) : undefined;
    return { memberId: linked?.id ?? null, via: caller.via };
  }

  // ------------------------------------------------------------------ setup

  setup(input: {
    members: Member[];
    accounts?: Omit<Account, "profile">[];
    settings?: Partial<Pick<Settings, "timeZone" | "escalateTo" | "redactAmountsInGroup" | "alarmLeadDays" | "escalateAfterHours">>;
    chat?: ChatTarget;
  }): Promise<{ household: HouseholdSummary }> {
    return this.serial(async () => {
      const existing = await this.deps.store.load();
      let h = existing ?? createHousehold();
      // Keep Telegram links for members who stay.
      const members = input.members.map((m) => {
        const before = h.members.find((x) => x.id === m.id);
        return before?.telegramUserId && !m.telegramUserId ? { ...m, telegramUserId: before.telegramUserId } : { ...m };
      });
      const accounts = input.accounts?.map((a) => {
        const before = h.accounts.find((x) => x.id === a.id);
        return { ...a, shared: a.shared ?? false, profile: before?.profile ?? null } as Account;
      });
      h = setupHousehold(h, { members, ...(accounts ? { accounts } : {}), ...(input.settings ? { settings: input.settings } : {}), ...(input.chat ? { chat: input.chat } : {}) });
      await this.deps.store.save(h);
      return { household: summarize(h, this.now()) };
    });
  }

  /** A member id from the family's own word for them: an id, a first name, or "everyone". */
  async memberIdFor(word: string, opts: { allowEveryone?: boolean } = {}): Promise<string> {
    const h = await this.household();
    const w = word.trim().toLowerCase();
    if (opts.allowEveryone && ["everyone", "everybody", "all", "family", "the family", "e"].includes(w)) return EVERYONE;
    const m = h.members.find((x) => x.id === w || x.name.toLowerCase() === w);
    if (!m) throw new ClawbackError(`Who is "${word}"? Members: ${h.members.map((x) => x.name).join(", ")}.`, "bad_member");
    return m.id;
  }

  async status(): Promise<{ ready: boolean; household: HouseholdSummary | null }> {
    const h = await this.deps.store.load();
    return { ready: h !== null, household: h ? summarize(h, this.now()) : null };
  }

  /** Links the person who tapped or wrote to a household member. */
  linkMember(input: { memberId: string; telegramUserId: string }): Promise<{ note: string }> {
    return this.serial(async () => {
      const h = structuredClone(await this.household());
      const m = h.members.find((x) => x.id === input.memberId);
      if (!m) throw new ClawbackError(`Unknown member ${input.memberId}.`, "bad_member");
      if (m.telegramUserId && m.telegramUserId !== input.telegramUserId) {
        throw new ClawbackError(`${m.name} is already linked to another Telegram account.`, "already_linked");
      }
      for (const other of h.members) if (other.telegramUserId === input.telegramUserId) delete other.telegramUserId;
      m.telegramUserId = input.telegramUserId;
      await this.deps.store.save(h);
      return { note: `Thanks, ${m.name}. ClawBack will know your taps from now on.` };
    });
  }

  // ------------------------------------------------------------------ statements

  importStatement(input: {
    /** A file the person attached or named. */
    ref?: string;
    /** File contents uploaded through the page. */
    upload?: StatementFile;
    accountId?: string;
    account?: { label: string; ownerId: string; shared?: boolean };
    dayFirst?: boolean;
    post?: boolean;
  }): Promise<{ summary: ImportSummary; delivery: Delivery }> {
    return this.serial(async () => {
      let h = await this.household();
      if (!input.ref && !input.upload) throw new ClawbackError("Name the statement file to import.", "no_file");
      const file = input.upload ?? (await this.deps.readStatement(input.ref!));
      let accountId = input.accountId;
      if (!accountId) {
        if (!input.account) {
          if (h.accounts.length === 1) accountId = h.accounts[0]!.id;
          else throw new ClawbackError(`Which account is ${file.fileName} from? ${h.accounts.map((a) => `${a.label} (${a.id})`).join(", ") || "No accounts yet: give a label and owner."}`, "which_account");
        } else {
          const r = ensureAccount(h, input.account);
          h = r.household;
          accountId = r.account.id;
        }
      }
      const r = this.importInto(h, file, accountId, input.dayFirst);
      await this.deps.store.save(r.household);
      const delivery = await this.deliver(r.household, r.messages, input.post ?? true);
      return { summary: r.summary, delivery };
    });
  }

  /** One statement in: the summary, what it proved about cancellations, then the questions. */
  private importInto(h: Household, file: StatementFile, accountId: string, dayFirst?: boolean): { household: Household; summary: ImportSummary; messages: ChatMessage[] } {
    const now = this.now();
    const r = importStatement(h, { text: file.text, fileName: file.fileName, accountId, now, ...(dayFirst !== undefined ? { dayFirst } : {}) });
    let next = r.household;
    const messages = [...importSummaryMessages(next, r.summary), ...(r.summary.ok ? verificationMessages(next, r.summary) : [])];
    const questions = r.summary.ok ? followUpQuestions(next, r.summary) : [];
    if (questions.length) next = markAsked(next, questions.flatMap((q) => q.subIds), todayOf(next, now));
    return { household: next, summary: r.summary, messages: [...messages, ...questions] };
  }

  // ------------------------------------------------------------------ trials and names

  logTrial(input: { service: string; start: string; length: string; price?: string; memberId?: string; sourceText?: string; caller: Caller; post?: boolean }): Promise<{
    subId: string;
    cancelBy: IsoDate | null;
    note: string;
    delivery: Delivery;
  }> {
    return this.serial(async () => {
      let h = await this.household();
      const actor = this.actorFor(h, input.caller);
      const memberId = input.memberId ?? actor.memberId;
      if (!memberId) throw new ClawbackError("Whose trial is it? Name the family member.", "which_member");
      const now = this.now();
      const r = logTrial(h, {
        service: input.service,
        start: input.start,
        length: input.length,
        memberId,
        actor,
        now,
        ...(input.price !== undefined ? { price: input.price } : {}),
        ...(input.sourceText !== undefined ? { sourceText: input.sourceText } : {}),
      });
      h = r.household;
      const today = todayOf(h, now);
      const daysLeft = r.sub.cancelBy ? diffDays(today, r.sub.cancelBy) : 0;
      const alarm = r.sub.cancelBy && daysLeft >= 0 ? dueMessage(h, { kind: "trial_alarm", subId: r.sub.id, daysLeft, snoozed: false }) : null;
      const ack = afterDecision(h, r.sub, r.note);
      await this.deps.store.save(h);
      const delivery = await this.deliver(h, alarm ? [ack, alarm] : [ack], input.post ?? true);
      return { subId: r.sub.id, cancelBy: r.sub.cancelBy, note: r.note, delivery };
    });
  }

  nameMerchant(input: { subId: string; name: string; evidenceQuote: string; source: "ai-checked" | "user"; caller: Caller }): Promise<{ note: string }> {
    return this.serial(async () => {
      const h = await this.household();
      const r = nameMerchant(h, { ...input, actor: this.actorFor(h, input.caller), now: this.now() });
      await this.deps.store.save(r.household);
      return { note: `Renamed to ${r.sub.displayName}.` };
    });
  }

  // ------------------------------------------------------------------ decisions

  decide(input: { subId: string; action: DecideAction; caller: Caller; assigneeId?: string; post?: boolean }): Promise<{ note: string; status: Subscription["status"]; delivery: Delivery }> {
    return this.serial(async () => {
      const h = await this.household();
      const actor = this.actorFor(h, input.caller);
      const r = decide(h, { subId: input.subId, action: input.action, actor, now: this.now(), ...(input.assigneeId ? { assigneeId: input.assigneeId } : {}) });
      await this.deps.store.save(r.household);
      const message = input.caller.via === "page" ? pageActionNote(r.household, r.sub, r.note) : afterDecision(r.household, r.sub, r.note);
      const delivery = await this.deliver(r.household, [message], input.post ?? true);
      return { note: r.note, status: r.sub.status, delivery };
    });
  }

  setOwner(input: { subId: string; ownerId: string; caller: Caller; post?: boolean }): Promise<{ note: string; delivery: Delivery }> {
    return this.serial(async () => {
      const h = await this.household();
      const actor = this.actorFor(h, input.caller);
      const r = setOwner(h, { subId: input.subId, ownerId: input.ownerId, actor, now: this.now() });
      await this.deps.store.save(r.household);
      const by = memberName(r.household, actor.memberId);
      const ack = ownerAck(r.household, r.sub, by);
      const message = input.caller.via === "page" ? pageActionNote(r.household, r.sub, ack.text.replace(/^\S+\s/u, "")) : ack;
      const delivery = await this.deliver(r.household, [message], input.post ?? true);
      return { note: ack.text, delivery };
    });
  }

  // ------------------------------------------------------------------ scheduled

  checkin(input: { post?: boolean } = {}): Promise<{ delivery: Delivery }> {
    return this.serial(async () => {
      let h = await this.household();
      const now = this.now();
      const message = checkinMessage(h, todayOf(h, now));
      h = markAsked(h, message.subIds, todayOf(h, now));
      await this.deps.store.save(h);
      return { delivery: await this.deliver(h, [message], input.post ?? true) };
    });
  }

  due(input: { post?: boolean } = {}): Promise<{ count: number; delivery: Delivery }> {
    return this.serial(async () => {
      const h0 = await this.household();
      const r = runDue(h0, this.now());
      await this.deps.store.save(r.household);
      const messages = r.due.map((d) => dueMessage(r.household, d)).filter((m): m is ChatMessage => m !== null);
      return { count: messages.length, delivery: await this.deliver(r.household, messages, input.post ?? true) };
    });
  }

  // ------------------------------------------------------------------ reading

  async overview(input: { status?: Subscription["status"]; ownerId?: string; flag?: string; limit?: number } = {}): Promise<Overview> {
    const h = await this.household();
    const t = totals(h);
    const today = todayOf(h, this.now());
    let subs = h.subscriptions.filter((s) => s.status !== "ended");
    if (input.status) subs = subs.filter((s) => s.status === input.status);
    if (input.ownerId) subs = subs.filter((s) => (input.ownerId === "none" ? s.ownerId === null : s.ownerId === input.ownerId));
    if (input.flag) subs = subs.filter((s) => openFlags(h, s).some((f) => f.type === input.flag));
    subs = [...subs].sort((a, b) => b.monthlyEquivalentCents - a.monthlyEquivalentCents || a.displayName.localeCompare(b.displayName));
    const limit = Math.min(input.limit ?? 100, 100);
    return {
      today,
      household: summarize(h, this.now()),
      totals: {
        foundCount: t.foundCount,
        payingCount: t.payingCount,
        monthlyCents: t.monthlyCents,
        yearlyCents: t.yearlyCents,
        leaksYearlyCents: t.leaksYearlyCents,
        clawedBackYearlyCents: t.clawedBackYearlyCents,
        needOwner: t.needOwner,
        needDecision: t.needDecision,
      },
      leaks: t.leaks.map((l) => ({ ...l, name: findSub(h, l.subId).displayName })),
      clawedBack: t.clawedBack.map((c) => ({ ...c, name: findSub(h, c.subId).displayName })),
      subscriptions: subs.slice(0, limit).map((s) => describe(h, s, today)),
      truncated: subs.length > limit,
    };
  }

  /** The evidence drawer: every statement line behind one item, and its history. */
  async details(input: { subId: string }): Promise<SubDetails> {
    const h = await this.household();
    const s = findSub(h, input.subId);
    const today = todayOf(h, this.now());
    const evidence = h.transactions
      .filter((t) => s.evidenceTxIds.includes(t.id))
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((t) => ({ date: t.date, descriptor: t.descriptorRaw, amountCents: t.amountCents, file: t.sourceFile, line: t.sourceLine }));
    return { ...describe(h, s, today), ruleText: s.ruleText, evidence, history: s.history.slice(-50) };
  }

  // ------------------------------------------------------------------ Telegram buttons

  /** A button tap. Deterministic: no AI is involved between the tap and the edited message. */
  handleCallback(input: { value: string; telegramUserId?: string }): Promise<Reply> {
    return this.serial(async () => {
      const parsed = parseCallback(input.value);
      if (!parsed) return { followUps: [] };
      const h = await this.deps.store.load();
      if (!h) return { followUps: [text("ClawBack isn't set up yet.")] };
      const caller: Caller = { via: "chat", ...(input.telegramUserId ? { telegramUserId: input.telegramUserId } : {}) };

      if (parsed.verb === "iam") {
        const memberId = memberFromArg(h, parsed.arg);
        if (!memberId || memberId === EVERYONE || !input.telegramUserId) return { followUps: [] };
        const next = structuredClone(h);
        const m = next.members.find((x) => x.id === memberId)!;
        if (m.telegramUserId && m.telegramUserId !== input.telegramUserId) {
          return { followUps: [text(`${m.name} is already linked to another Telegram account.`)] };
        }
        for (const other of next.members) if (other.telegramUserId === input.telegramUserId) delete other.telegramUserId;
        m.telegramUserId = input.telegramUserId;
        await this.deps.store.save(next);
        return { edit: text(`Thanks, ${m.name}. Tap your choice again on the message above.`), followUps: [] };
      }

      const actor = this.actorFor(h, caller);
      if (!actor.memberId) return { followUps: [whoAreYou(h, parsed.subId)] };
      const now = this.now();
      try {
        if (parsed.verb === "own") {
          const ownerId = memberFromArg(h, parsed.arg);
          if (!ownerId) return { followUps: [] };
          const r = setOwner(h, { subId: parsed.subId, ownerId, actor, now });
          await this.deps.store.save(r.household);
          const follow = r.sub.status === "decide" ? flagQuestion(r.household, r.sub) : null;
          return { edit: ownerAck(r.household, r.sub, memberName(r.household, actor.memberId)), followUps: follow ? [follow] : [] };
        }
        const assigneeId = memberFromArg(h, parsed.arg) ?? undefined;
        const r = decide(h, { subId: parsed.subId, action: parsed.verb, actor, now, ...(assigneeId && assigneeId !== EVERYONE ? { assigneeId } : {}) });
        await this.deps.store.save(r.household);
        return { edit: afterDecision(r.household, r.sub, r.note), followUps: [] };
      } catch (error) {
        if (error instanceof ClawbackError) return { followUps: [text(error.message)] };
        throw error;
      }
    });
  }

  // ------------------------------------------------------------------ demo mode

  demo(input: {
    action: "setup" | "load" | "today" | "next_day" | "act_as" | "january" | "reset";
    day?: IsoDate;
    memberId?: string | null;
    chat?: ChatTarget;
    post?: boolean;
  }): Promise<{ note: string; delivery: Delivery }> {
    return this.serial(async () => {
      const assets = this.deps.demo;
      const none: Delivery = { posted: 0, messages: [] };
      const now = this.now();
      if (input.action === "reset") {
        await this.deps.store.clear();
        return { note: "ClawBack was reset. Nothing is stored now.", delivery: none };
      }
      if (input.action === "setup" || input.action === "load") {
        if (!assets) throw new ClawbackError("The sample household isn't bundled with this install.", "no_demo");
        const before = await this.deps.store.load();
        const m = assets.manifest;
        let h: Household;
        if (input.action === "load") h = loadSampleHousehold(m, assets.readFile, now).household;
        else {
          h = createHousehold({ settings: { ...m.settings, demoMode: true, demoToday: m.demoStartDay } });
          h = setupHousehold(h, { members: m.members, accounts: m.accounts });
        }
        h = carryOver(before, h, input.chat);
        await this.deps.store.save(h);
        const what = input.action === "load" ? `with ${h.subscriptions.length} subscriptions imported` : "with no statements yet";
        return { note: `Loaded the fictional Rivera household (${h.members.map((x) => x.name).join(", ")}) ${what}. Today is ${formatDay(todayOf(h, now))}.`, delivery: none };
      }
      const h = await this.household();
      if (!h.settings.demoMode) throw new ClawbackError("Demo controls only work in demo mode.", "demo_off");
      if (input.action === "act_as") {
        const next = structuredClone(h);
        if (input.memberId && !next.members.some((x) => x.id === input.memberId)) throw new ClawbackError(`Unknown member ${input.memberId}.`, "bad_member");
        next.actingAs = input.memberId ?? null;
        await this.deps.store.save(next);
        return { note: next.actingAs ? `Taps and messages now count as ${memberName(next, next.actingAs)} (demo).` : "Back to telling people apart by their Telegram account.", delivery: none };
      }
      if (input.action === "today" || input.action === "next_day") {
        const day = input.action === "next_day" ? addDays(todayOf(h, now), 1) : input.day;
        if (!day || !/^\d{4}-\d{2}-\d{2}$/u.test(day)) throw new ClawbackError("Give the demo day as YYYY-MM-DD.", "bad_day");
        let next = setDemoToday(h, day, now).household;
        const r = runDue(next, now);
        next = r.household;
        await this.deps.store.save(next);
        const messages = r.due.map((d) => dueMessage(next, d)).filter((x): x is ChatMessage => x !== null);
        const delivery = await this.deliver(next, messages, input.post ?? true);
        return { note: `Demo clock set to ${formatDay(day)}. ${messages.length ? `${messages.length} message(s) due.` : "Nothing due."}`, delivery };
      }
      // january: the statements that arrive after the demo week, for verification.
      if (!assets) throw new ClawbackError("The sample household isn't bundled with this install.", "no_demo");
      let next = h;
      const all: ChatMessage[] = [];
      for (const st of assets.manifest.january) {
        const r = this.importInto(next, { text: assets.readFile(st.file), fileName: st.file.split("/").pop()! }, st.accountId);
        next = r.household;
        all.push(...r.messages);
      }
      await this.deps.store.save(next);
      return { note: "Imported the January statements.", delivery: await this.deliver(next, all, input.post ?? true) };
    });
  }
}

// -------------------------------------------------------------------- views

export interface HouseholdSummary {
  members: { id: string; name: string; role: Member["role"]; linked: boolean }[];
  accounts: { id: string; label: string; ownerId: string; shared: boolean }[];
  chat: ChatTarget | null;
  today: IsoDate;
  timeZone: string;
  demoMode: boolean;
  actingAs: string | null;
  redactAmountsInGroup: boolean;
  imports: number;
}

export interface SubView {
  id: string;
  name: string;
  accountId: string | null;
  accountLabel: string;
  kind: Subscription["kind"];
  cadence: Subscription["cadence"];
  amountCents: number;
  monthlyCents: number;
  status: Subscription["status"];
  ownerId: string | null;
  ownerName: string | null;
  flags: string[];
  lastCharge: IsoDate | null;
  nextExpected: IsoDate | null;
  trialEnd: IsoDate | null;
  cancelBy: IsoDate | null;
  daysToCancelBy: number | null;
  claimedBy: string | null;
  /** The first day a statement can prove a cancellation (expected charge + grace). */
  proofOn: IsoDate | null;
  verifiedOn: IsoDate | null;
  /** A trial cancelled before it turned paid. */
  avoided: boolean;
  confidence: Subscription["confidence"];
  nameSource: Subscription["nameSource"];
}

export interface Overview {
  today: IsoDate;
  household: HouseholdSummary;
  totals: {
    foundCount: number;
    payingCount: number;
    monthlyCents: number;
    yearlyCents: number;
    leaksYearlyCents: number;
    clawedBackYearlyCents: number;
    needOwner: number;
    needDecision: number;
  };
  leaks: { subId: string; name: string; reason: string; yearlyCents: number }[];
  clawedBack: { subId: string; name: string; yearlyCents: number; avoided: boolean }[];
  subscriptions: SubView[];
  truncated: boolean;
}

export interface SubDetails extends SubView {
  ruleText: string;
  evidence: { date: IsoDate; descriptor: string; amountCents: number; file: string; line: number }[];
  history: Subscription["history"];
}

function summarize(h: Household, now: Date): HouseholdSummary {
  return {
    members: h.members.map((m) => ({ id: m.id, name: m.name, role: m.role, linked: Boolean(m.telegramUserId) })),
    accounts: h.accounts.map((a) => ({ id: a.id, label: a.label, ownerId: a.ownerId, shared: a.shared })),
    chat: h.chat,
    today: todayOf(h, now),
    timeZone: h.settings.timeZone,
    demoMode: h.settings.demoMode,
    actingAs: h.actingAs,
    redactAmountsInGroup: h.settings.redactAmountsInGroup,
    imports: h.imports.length,
  };
}

function describe(h: Household, s: Subscription, today: IsoDate): SubView {
  const account = s.accountId ? h.accounts.find((a) => a.id === s.accountId) : undefined;
  return {
    id: s.id,
    name: s.displayName,
    accountId: s.accountId,
    accountLabel: account?.label ?? "Logged in chat",
    kind: s.kind,
    cadence: s.cadence,
    amountCents: s.amountCents,
    monthlyCents: s.monthlyEquivalentCents,
    status: s.status,
    ownerId: s.ownerId,
    ownerName: s.ownerId ? memberName(h, s.ownerId) : null,
    flags: [...new Set(openFlags(h, s).map((f) => f.type))],
    lastCharge: s.lastCharge,
    nextExpected: s.nextExpected,
    trialEnd: s.trialEnd,
    cancelBy: s.cancelBy,
    daysToCancelBy: s.cancelBy ? diffDays(today, s.cancelBy) : null,
    claimedBy: s.claimedBy,
    proofOn: s.watch && s.status === "cancelled_unverified" ? addDays(s.watch.expectedOn, VERIFY_GRACE_DAYS) : null,
    verifiedOn: s.verifiedOn,
    avoided: s.avoided,
    confidence: s.confidence,
    nameSource: s.nameSource,
  };
}

function text(t: string): ChatMessage {
  return { presentation: { blocks: [{ type: "text", text: t }] }, text: t, subIds: [] };
}

function whoAreYou(h: Household, subId: string): ChatMessage {
  const choices = h.members.filter((m) => !m.telegramUserId);
  const t = "I don't know who you are yet. Which family member are you?";
  if (choices.length === 0) return text("Every family member is already linked to a Telegram account.");
  return {
    presentation: {
      blocks: [
        { type: "text", text: t },
        {
          type: "buttons",
          buttons: choices.map((m) => ({ label: m.name, action: { type: "callback" as const, value: callbackValue("iam", subId, String(h.members.indexOf(m))) } })),
        },
      ],
    },
    text: t,
    subIds: [subId],
  };
}

/** A fresh sample keeps the chat it was bound to and the family's Telegram links. */
function carryOver(before: Household | null, h: Household, chat: ChatTarget | undefined): Household {
  const next = structuredClone(h);
  next.chat = chat ?? before?.chat ?? null;
  for (const m of next.members) {
    const old = before?.members.find((x) => x.id === m.id);
    if (old?.telegramUserId) m.telegramUserId = old.telegramUserId;
  }
  return next;
}

export { ClawbackError };
