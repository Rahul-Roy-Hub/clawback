import { addDays, diffDays, formatDay, formatShortDate } from "./dates.js";
import { formatMoney, formatMoneyRound } from "./money.js";
import { memberName, openFlags, totals, type DueItem, type ImportSummary } from "./ledger.js";
import { EVERYONE, type Flag, type Household, type IsoDate, type Subscription } from "./types.js";

// Every message ClawBack posts, built from code. The AI never writes these numbers.
// Shapes follow OpenClaw's MessagePresentation so Telegram shows real buttons.

export type Tone = "neutral" | "info" | "success" | "warning" | "danger";
export interface Button {
  label: string;
  action: { type: "callback"; value: string };
  style?: "primary" | "secondary" | "success" | "danger";
}
export type Block =
  | { type: "text"; text: string }
  | { type: "context"; text: string }
  | { type: "divider" }
  | { type: "buttons"; buttons: Button[] };
export interface Presentation {
  title?: string;
  tone?: Tone;
  blocks: Block[];
}
export interface ChatMessage {
  presentation: Presentation;
  /** Plain-text version for channels without cards, and for logs. */
  text: string;
  subIds: string[];
}

// ---------------------------------------------------------------- callbacks

export const CALLBACK_NAMESPACE = "cb";
/** Telegram allows 64 bytes; OpenClaw's agent mark takes 2. */
export const MAX_CALLBACK_BYTES = 62;
export type Verb = "own" | "keep" | "cancel" | "claim" | "done" | "snooze" | "resub" | "stillon" | "ended" | "iam";
const VERBS: Verb[] = ["own", "keep", "cancel", "claim", "done", "snooze", "resub", "stillon", "ended", "iam"];

export function callbackValue(verb: Verb, subId: string, arg?: string): string {
  const v = [CALLBACK_NAMESPACE, verb, subId, ...(arg !== undefined ? [arg] : [])].join(":");
  if (new TextEncoder().encode(v).length > MAX_CALLBACK_BYTES) throw new Error(`callback value too long: ${v}`);
  return v;
}

export function parseCallback(value: string): { verb: Verb; subId: string; arg?: string } | null {
  const m = /^(?:callback_data:\s*)?cb:([a-z]+):([a-z0-9]{5})(?::([a-z0-9-]{1,24}))?$/u.exec(value.trim());
  if (!m || !VERBS.includes(m[1] as Verb)) return null;
  return { verb: m[1] as Verb, subId: m[2]!, ...(m[3] !== undefined ? { arg: m[3] } : {}) };
}

/** Member index in callbacks keeps values short: "0".."7", or "e" for Everyone. */
export function memberArg(h: Household, memberId: string): string {
  if (memberId === EVERYONE) return "e";
  const i = h.members.findIndex((m) => m.id === memberId);
  if (i < 0) throw new Error(`unknown member ${memberId}`);
  return String(i);
}

export function memberFromArg(h: Household, arg: string | undefined): string | null {
  if (arg === undefined) return null;
  if (arg === "e") return EVERYONE;
  const m = /^\d$/u.test(arg) ? h.members[Number(arg)] : undefined;
  return m?.id ?? null;
}

// ---------------------------------------------------------------- formatting

function money(h: Household, cents: number): string {
  return h.settings.redactAmountsInGroup ? "•••" : formatMoney(cents);
}
function moneyRound(h: Household, cents: number): string {
  return h.settings.redactAmountsInGroup ? "•••" : formatMoneyRound(cents);
}
function per(s: Subscription): string {
  switch (s.cadence) {
    case "weekly":
      return "/wk";
    case "4-weekly":
      return " every 4 weeks";
    case "monthly":
      return "/mo";
    case "annual":
      return "/yr";
  }
}
export function priceText(h: Household, s: Subscription): string {
  return `${money(h, s.amountCents)}${per(s)}`;
}
function accountLabel(h: Household, s: Subscription): string {
  return h.accounts.find((a) => a.id === s.accountId)?.label ?? "no card yet";
}
const btn = (label: string, value: string, style?: Button["style"]): Button => ({
  label,
  action: { type: "callback", value },
  ...(style ? { style } : {}),
});

export function presentationText(p: Presentation): string {
  const lines: string[] = [];
  if (p.title) lines.push(p.title);
  for (const b of p.blocks) {
    if (b.type === "text" || b.type === "context") lines.push(b.text);
    else if (b.type === "divider") lines.push("—");
    else lines.push(b.buttons.map((x) => `[ ${x.label} ]`).join("  "));
  }
  return lines.join("\n");
}

function msg(presentation: Presentation, subIds: string[]): ChatMessage {
  return { presentation, text: presentationText(presentation), subIds };
}

// ---------------------------------------------------------------- questions

export function ownerQuestion(h: Household, s: Subscription): ChatMessage {
  const since = s.firstCharge ? ` since ${formatShortDate(s.firstCharge)}` : "";
  const buttons = [...h.members.map((m) => btn(m.name, callbackValue("own", s.id, memberArg(h, m.id)))), btn("Everyone", callbackValue("own", s.id, "e"))];
  return msg(
    {
      tone: "info",
      blocks: [
        { type: "text", text: `🙋 Whose is ${s.displayName}? ${priceText(h, s)} on ${accountLabel(h, s)}${since}.` },
        { type: "buttons", buttons },
      ],
    },
    [s.id],
  );
}

/**
 * The main question for an item's most important open flag, or null if nothing is open.
 * Once someone has said it's cancelled there is nothing to ask: the next statement
 * proves it, or a new charge turns it into a zombie, which has its own message.
 */
export function flagQuestion(h: Household, s: Subscription): ChatMessage | null {
  if (s.status === "cancelled_unverified" || s.status === "cancelled_verified") return null;
  const open = openFlags(h, s);
  const find = <T extends Flag["type"]>(t: T) => open.find((f): f is Extract<Flag, { type: T }> => f.type === t);
  const keep = btn("Keep it", callbackValue("keep", s.id));
  const cancel = btn("Cancel it", callbackValue("cancel", s.id), "danger");
  const cameBack = find("came_back");
  if (cameBack) {
    return msg(
      {
        tone: "warning",
        blocks: [
          {
            type: "text",
            text: `🔁 ${s.displayName} stopped after ${formatShortDate(cameBack.stoppedAfter)} and charged again on ${formatShortDate(cameBack.restartedOn)} (${priceText(h, s)}, ${accountLabel(h, s)}). Did someone re-subscribe?`,
          },
          { type: "buttons", buttons: [btn("We re-subscribed", callbackValue("resub", s.id)), cancel] },
        ],
      },
      [s.id],
    );
  }
  const trial = find("trial_turned_paid");
  if (trial) {
    return msg(
      {
        tone: "warning",
        blocks: [
          {
            type: "text",
            text: `🎣 ${s.displayName} started as a ${money(h, trial.trialCents)} trial on ${formatShortDate(trial.trialOn)} and has charged ${priceText(h, s)} since ${formatShortDate(trial.paidOn)}. Keep it?`,
          },
          { type: "buttons", buttons: [keep, cancel] },
        ],
      },
      [s.id],
    );
  }
  const dup = find("duplicate");
  if (dup) {
    const partners = dup.withIds.map((id) => h.subscriptions.find((x) => x.id === id)).filter((x): x is Subscription => !!x);
    const all = [s, ...partners];
    const where = all.map((x) => `${accountLabel(h, x)} (${priceText(h, x)})`).join(" and ");
    const hint = dup.reason === "two-members" ? " One family plan might cover everyone." : "";
    return msg(
      {
        tone: "warning",
        blocks: [
          { type: "text", text: `👯 ${s.displayName} is paid more than once: ${where}.${hint}` },
          {
            type: "buttons",
            buttons: [
              ...all.map((x) => {
                const payer = h.accounts.find((a) => a.id === x.accountId);
                const label =
                  dup.reason === "two-members" && payer ? `Cancel ${memberName(h, payer.ownerId)}'s` : `Cancel the ${money(h, x.amountCents)} one`;
                return btn(label, callbackValue("cancel", x.id), "danger");
              }),
              btn("Keep both", callbackValue("keep", s.id)),
            ],
          },
        ],
      },
      all.map((x) => x.id),
    );
  }
  const price = find("price_up");
  if (price) {
    return msg(
      {
        tone: "info",
        blocks: [
          {
            type: "text",
            text: `📈 ${s.displayName} went up from ${money(h, price.fromCents)} to ${money(h, price.toCents)}${per(s)} on ${formatShortDate(price.on)}. Still worth it?`,
          },
          { type: "buttons", buttons: [keep, cancel] },
        ],
      },
      [s.id],
    );
  }
  const maybeTrial = find("possible_trial");
  if (maybeTrial) {
    return msg(
      {
        tone: "info",
        blocks: [
          {
            type: "text",
            text: `🎣 ${s.displayName} charged ${money(h, maybeTrial.cents)} once, on ${formatShortDate(maybeTrial.on)}. It often starts as a trial and renews monthly. Keep it?`,
          },
          { type: "buttons", buttons: [keep, cancel] },
        ],
      },
      [s.id],
    );
  }
  const stopped = find("maybe_stopped");
  if (stopped) {
    return msg(
      {
        tone: "neutral",
        blocks: [
          { type: "text", text: `❓ No ${s.displayName} charge since ${formatShortDate(stopped.lastCharge)}. Did someone cancel it, or did a card fail?` },
          { type: "buttons", buttons: [btn("Yes, it's cancelled", callbackValue("ended", s.id)), btn("It should still be on", callbackValue("stillon", s.id))] },
        ],
      },
      [s.id],
    );
  }
  return null;
}

// ---------------------------------------------------------------- import summary

export function importSummaryMessages(h: Household, summary: ImportSummary): ChatMessage[] {
  if (summary.needsDateOrder) {
    return [
      msg(
        {
          tone: "info",
          blocks: [
            { type: "text", text: `📄 ${summary.file}: ${summary.needsDateOrder.message}` },
            { type: "context", text: `Examples: ${summary.needsDateOrder.samples.join(", ")}` },
          ],
        },
        [],
      ),
    ];
  }
  if (!summary.ok) {
    return [msg({ tone: "danger", blocks: [{ type: "text", text: `📄 ${summary.file}: ${summary.error ?? "couldn't read this file."}` }] }, [])];
  }
  const t = totals(h);
  const lines: string[] = [];
  const cov = summary.coverage ? ` (${formatShortDate(summary.coverage.from)} – ${formatShortDate(summary.coverage.to)})` : "";
  lines.push(`📄 Read ${summary.rowsRead} rows from ${summary.accountLabel}${cov}.`);
  if (summary.duplicates > 0) lines.push(`${summary.duplicates} were already imported, so they were skipped.`);
  if (summary.rejected.length > 0) {
    // Group rows that were set aside for the same reason: "lines 1–3: above the header row".
    const groups = new Map<string, number[]>();
    for (const r of summary.rejected) groups.set(r.reason, [...(groups.get(r.reason) ?? []), r.line]);
    const shown = [...groups.entries()].slice(0, 3).map(([reason, ls]) => {
      const where = ls.length === 1 ? `line ${ls[0]}` : ls.length === ls[ls.length - 1]! - ls[0]! + 1 ? `lines ${ls[0]}–${ls[ls.length - 1]}` : `lines ${ls.join(", ")}`;
      return `${where}: ${reason}`;
    });
    lines.push(`${summary.rejected.length} ${summary.rejected.length === 1 ? "row" : "rows"} set aside (${shown.join("; ")}${groups.size > 3 ? "; …" : ""}).`);
  }
  const blocks: Block[] = [
    { type: "text", text: lines.join("\n") },
    {
      type: "text",
      text: `🦞 ${t.foundCount} subscriptions found across ${h.accounts.length} ${h.accounts.length === 1 ? "account" : "accounts"}: ${money(h, t.monthlyCents)}/mo (${moneyRound(h, t.yearlyCents)}/yr).`,
    },
  ];
  if (t.leaksYearlyCents > 0) blocks.push({ type: "text", text: `💸 Leaks found: ${moneyRound(h, t.leaksYearlyCents)}/yr.` });
  const doubles = summary.newFlags.filter((e) => e.flag.type === "double_charge");
  for (const d of doubles) {
    const s = h.subscriptions.find((x) => x.id === d.subId)!;
    const f = d.flag as Extract<Flag, { type: "double_charge" }>;
    blocks.push({ type: "context", text: `⚠ ${s.displayName} charged twice around ${formatShortDate(f.on)}. Worth asking for a refund.` });
  }
  const asks: string[] = [];
  if (summary.needOwnerIds.length) asks.push(`${summary.needOwnerIds.length} need an owner`);
  // Count only what followUpQuestions will really ask about.
  const decisions = new Set(
    summary.newFlags
      .filter((e) => e.flag.type !== "double_charge")
      .map((e) => h.subscriptions.find((x) => x.id === e.subId))
      .filter((s) => s !== undefined && flagQuestion(h, s) !== null),
  );
  if (decisions.size) asks.push(`${decisions.size} need a decision`);
  if (asks.length) blocks.push({ type: "context", text: `${asks.join(", ")}. Questions follow.` });
  return [msg({ title: "🦞 ClawBack · statement read", tone: "info", blocks }, [])];
}

/** The follow-up questions after an import: owners first, then flags. One message each. */
export function followUpQuestions(h: Household, summary: ImportSummary, limit = 12): ChatMessage[] {
  const out: ChatMessage[] = [];
  const seen = new Set<string>();
  for (const id of summary.needOwnerIds) {
    const s = h.subscriptions.find((x) => x.id === id);
    if (s) out.push(ownerQuestion(h, s));
  }
  for (const e of summary.newFlags) {
    if (seen.has(e.subId) || e.flag.type === "double_charge") continue;
    const s = h.subscriptions.find((x) => x.id === e.subId);
    if (!s) continue;
    const q = flagQuestion(h, s);
    if (q) {
      q.subIds.forEach((id) => seen.add(id));
      out.push(q);
    }
  }
  return out.slice(0, limit);
}

// ---------------------------------------------------------------- after a tap

/** The edited message after someone taps a button: the outcome, plus any next step. */
export function afterDecision(h: Household, s: Subscription, note: string): ChatMessage {
  const blocks: Block[] = [];
  if (s.status === "cancel_claimed") {
    blocks.push({ type: "text", text: `✅ ${note}` });
    blocks.push({ type: "buttons", buttons: [btn("Done, I cancelled it", callbackValue("done", s.id), "success")] });
  } else if (s.status === "cancelled_unverified") {
    blocks.push({ type: "text", text: `👍 ${note}` });
  } else {
    blocks.push({ type: "text", text: `👌 ${note}` });
    const q = flagQuestion(h, s);
    if (q && s.status === "decide") blocks.push(...q.presentation.blocks.filter((b) => b.type === "buttons"));
  }
  return msg({ tone: s.status === "cancel_claimed" ? "success" : "neutral", blocks }, [s.id]);
}

export function ownerAck(h: Household, s: Subscription, byName: string): ChatMessage {
  const owner = memberName(h, s.ownerId);
  const text = s.ownerId === EVERYONE ? `👪 ${s.displayName} is for everyone (set by ${byName}).` : `👤 ${s.displayName} is ${owner}'s (set by ${byName}).`;
  return msg({ blocks: [{ type: "text", text }] }, [s.id]);
}

// ---------------------------------------------------------------- due today

function daysLeftText(daysLeft: number): string {
  if (daysLeft <= 0) return "Today is the last day to cancel.";
  if (daysLeft === 1) return "Tomorrow is the last day to cancel.";
  return `${daysLeft} days left to cancel.`;
}

export function dueMessage(h: Household, item: DueItem): ChatMessage | null {
  const s = h.subscriptions.find((x) => x.id === item.subId);
  if (!s) return null;
  switch (item.kind) {
    case "trial_alarm": {
      const paid = s.trialEnd ? `turns paid ${formatDay(s.trialEnd)}` : "is about to turn paid";
      const price = s.amountCents ? ` (${priceText(h, s)})` : "";
      return msg(
        {
          title: `⏰ ${s.displayName} trial`,
          tone: "warning",
          blocks: [
            { type: "text", text: `${s.displayName} trial ${paid}${price}. Cancel by ${formatDay(s.cancelBy!)}.` },
            { type: "context", text: daysLeftText(item.daysLeft) },
            {
              type: "buttons",
              buttons: [
                btn("I'll cancel it", callbackValue("claim", s.id), "danger"),
                btn("Keep it", callbackValue("keep", s.id)),
                btn("Remind me tomorrow", callbackValue("snooze", s.id)),
              ],
            },
          ],
        },
        [s.id],
      );
    }
    case "claim_reminder": {
      const who = memberName(h, s.claimedBy);
      return msg(
        {
          tone: "warning",
          blocks: [
            { type: "text", text: `⏰ ${who}, ${s.displayName} still needs cancelling by ${formatDay(s.cancelBy!)}. ${daysLeftText(item.daysLeft)}` },
            { type: "buttons", buttons: [btn("Done, I cancelled it", callbackValue("done", s.id), "success")] },
          ],
        },
        [s.id],
      );
    }
    case "escalation": {
      const to = memberName(h, item.toMemberId);
      const by = s.cancelBy ? ` Cancel by ${formatDay(s.cancelBy)}.` : "";
      return msg(
        {
          tone: "warning",
          blocks: [
            { type: "text", text: `🔔 ${to}, nobody has picked up ${s.displayName} yet.${by}` },
            {
              type: "buttons",
              buttons: [btn("I'll cancel it", callbackValue("claim", s.id), "danger"), btn("Keep it", callbackValue("keep", s.id))],
            },
          ],
        },
        [s.id],
      );
    }
    case "verified": {
      const yearly = s.monthlyEquivalentCents * 12;
      const text = s.avoided
        ? `✅ Confirmed: ${s.displayName} never charged after the trial. Avoided ${money(h, s.monthlyEquivalentCents)}/mo (${money(h, yearly)}/yr).`
        : `✅ Confirmed: no ${s.displayName} charge on ${formatShortDate(s.watch?.expectedOn ?? s.verifiedOn!)}. Clawed back ${money(h, s.monthlyEquivalentCents)}/mo (${money(h, yearly)}/yr).`;
      return msg({ tone: "success", blocks: [{ type: "text", text }] }, [s.id]);
    }
    case "zombie": {
      const z = [...s.flags].reverse().find((f): f is Extract<Flag, { type: "zombie" }> => f.type === "zombie");
      const who = memberName(h, s.claimedBy);
      const text = z
        ? `⚠ ${s.displayName} charged ${money(h, z.cents)} again on ${formatShortDate(z.on)}, after ${who} marked it cancelled on ${formatShortDate(z.afterCancelledOn)}. ${who}, can you check the account?`
        : `⚠ ${s.displayName} charged again after it was cancelled.`;
      return msg(
        {
          title: "⚠ Zombie charge",
          tone: "danger",
          blocks: [{ type: "text", text }, { type: "buttons", buttons: [btn("I'll sort it out", callbackValue("claim", s.id), "danger")] }],
        },
        [s.id],
      );
    }
  }
}

/** What a new statement proved about earlier cancellations: charged again first, then verified. */
export function verificationMessages(h: Household, summary: ImportSummary): ChatMessage[] {
  return [
    ...summary.zombieIds.map((id) => dueMessage(h, { kind: "zombie", subId: id })),
    ...summary.verifiedIds.map((id) => dueMessage(h, { kind: "verified", subId: id })),
  ].filter((m): m is ChatMessage => m !== null);
}

// ---------------------------------------------------------------- the Sunday check-in

export function checkinMessage(h: Household, today: IsoDate, maxItems = 5): ChatMessage {
  const t = totals(h);
  const blocks: Block[] = [
    {
      type: "text",
      text: `${t.foundCount} subscriptions · ${money(h, t.monthlyCents)}/mo · ${moneyRound(h, t.yearlyCents)}/yr`,
    },
  ];
  const headline: string[] = [];
  if (t.leaksYearlyCents > 0) headline.push(`💸 Leaks found: ${moneyRound(h, t.leaksYearlyCents)}/yr`);
  if (t.clawedBackYearlyCents > 0) headline.push(`🦞 Clawed back: ${moneyRound(h, t.clawedBackYearlyCents)}/yr`);
  if (headline.length) blocks.push({ type: "text", text: headline.join(" · ") });

  const soon = addDays(today, 14);
  const upcoming = h.subscriptions
    .filter((s) => s.cancelBy && s.cancelBy >= today && s.cancelBy <= soon && ["trial", "cancel_claimed"].includes(s.status))
    .sort((a, b) => (a.cancelBy! < b.cancelBy! ? -1 : 1));
  for (const s of upcoming) {
    const who = s.claimedBy ? ` · ${memberName(h, s.claimedBy)} is on it` : "";
    blocks.push({ type: "text", text: `⏰ ${s.displayName} trial: cancel by ${formatDay(s.cancelBy!)} (${diffDays(today, s.cancelBy!)} days)${who}` });
  }

  const subIds: string[] = [];
  const pending = h.subscriptions
    .filter((s) => (s.status === "decide" || s.status === "maybe_stopped" || s.ownerId === null) && !["cancelled_verified", "ended"].includes(s.status))
    .sort((a, b) => b.monthlyEquivalentCents - a.monthlyEquivalentCents);
  const shown = new Set<string>();
  for (const s of pending) {
    if (subIds.length >= maxItems) break;
    if (shown.has(s.id)) continue;
    const q = s.status === "decide" || s.status === "maybe_stopped" ? flagQuestion(h, s) : null;
    const m = q ?? (s.ownerId === null ? ownerQuestion(h, s) : null);
    if (!m) continue;
    blocks.push({ type: "divider" }, ...m.presentation.blocks);
    m.subIds.forEach((id) => shown.add(id));
    subIds.push(s.id);
  }
  if (pending.length > subIds.length) {
    blocks.push({ type: "context", text: `${pending.length - subIds.length} more on the ClawBack page.` });
  }
  const quiet = upcoming.length === 0 && subIds.length === 0;
  if (quiet) blocks.push({ type: "context", text: `All quiet: nothing due this week.` });
  return msg({ title: "🦞 ClawBack · Sunday check-in", tone: quiet ? "neutral" : "info", blocks }, subIds);
}

/** One line the chat gets when someone acts on the dashboard page. */
export function pageActionNote(h: Household, s: Subscription, note: string): ChatMessage {
  return msg({ blocks: [{ type: "context", text: `🖥 From the dashboard: ${note}` }] }, [s.id]);
}
