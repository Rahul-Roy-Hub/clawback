import { parseStatement } from "./csv.js";
import { addDays, addLength, diffDays, formatDay, householdToday, nextExpectedDate, parseDateWords, parseLengthWords } from "./dates.js";
import { detectAll, monthlyEquivalent, type DetectedSeries } from "./detect.js";
import { hashId, shortId } from "./hash.js";
import { formatMoney, parseMoneyWords } from "./money.js";
import { identifyMerchant, lookupService, validateProposedName } from "./normalize.js";
import {
  EVERYONE,
  type Account,
  type Cadence,
  type Cents,
  type Flag,
  type HistoryEntry,
  type Household,
  type ImportRecord,
  type IsoDate,
  type Member,
  type RejectedRow,
  type Settings,
  type SubStatus,
  type Subscription,
} from "./types.js";

// The household's state and every change to it. Each change is a pure function:
// it takes a household and returns a new one, plus what happened.

/** Days after the expected charge date before a missing charge counts as proof. */
export const VERIFY_GRACE_DAYS = 3;

export const DEFAULT_SETTINGS: Settings = {
  currency: "USD",
  timeZone: "America/Los_Angeles",
  alarmLeadDays: [3, 1, 0],
  escalateAfterHours: 24,
  redactAmountsInGroup: false,
  demoMode: false,
};

export function createHousehold(init: { members?: Member[]; accounts?: Account[]; settings?: Partial<Settings> } = {}): Household {
  return {
    version: 1,
    members: init.members ?? [],
    accounts: init.accounts ?? [],
    settings: { ...DEFAULT_SETTINGS, ...init.settings },
    chat: null,
    transactions: [],
    subscriptions: [],
    imports: [],
    actingAs: null,
    merchantNames: {},
  };
}

export class ClawbackError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

export function todayOf(h: Household, now: Date = new Date()): IsoDate {
  return householdToday(h.settings, now);
}

export function memberName(h: Household, id: string | null | undefined): string {
  if (!id) return "nobody yet";
  if (id === EVERYONE) return "Everyone";
  return h.members.find((m) => m.id === id)?.name ?? id;
}

/** Find a member by id or by name, case-insensitively. */
export function findMember(h: Household, idOrName: string): Member | null {
  const q = idOrName.trim().toLowerCase();
  return h.members.find((m) => m.id.toLowerCase() === q || m.name.toLowerCase() === q) ?? null;
}

export function findSub(h: Household, id: string): Subscription {
  const s = h.subscriptions.find((x) => x.id === id);
  if (!s) throw new ClawbackError(`No subscription with id ${id}.`, "not_found");
  return s;
}

function entry(day: IsoDate, now: Date, by: string | null, action: string, note: string, via: HistoryEntry["via"]): HistoryEntry {
  return { at: now.toISOString(), day, byMemberId: by, action, note, via };
}

// ---------------------------------------------------------------- setup

export function setupHousehold(
  h: Household,
  input: { members: Member[]; accounts?: Account[]; settings?: Partial<Settings>; chat?: Household["chat"] },
): Household {
  const next = structuredClone(h);
  const ids = new Set<string>();
  for (const m of input.members) {
    if (!/^[a-z][a-z0-9-]{0,23}$/u.test(m.id)) throw new ClawbackError(`Member id "${m.id}" must be lowercase letters, digits or dashes.`, "bad_member");
    if (ids.has(m.id) || m.id === EVERYONE) throw new ClawbackError(`Member id "${m.id}" is used twice or reserved.`, "bad_member");
    ids.add(m.id);
  }
  if (input.members.length > 8) throw new ClawbackError("ClawBack supports up to 8 household members.", "bad_member");
  next.members = input.members.map((m) => ({ ...m }));
  if (input.accounts) next.accounts = input.accounts.map((a) => ({ ...a }));
  for (const a of next.accounts) {
    if (!ids.has(a.ownerId)) throw new ClawbackError(`Account ${a.label} belongs to unknown member ${a.ownerId}.`, "bad_account");
  }
  if (input.settings) next.settings = { ...next.settings, ...input.settings };
  if (next.settings.escalateTo && !ids.has(next.settings.escalateTo)) next.settings.escalateTo = input.members.find((m) => m.role === "adult")?.id;
  if (!next.settings.escalateTo) next.settings.escalateTo = input.members.find((m) => m.role === "adult")?.id;
  if (input.chat !== undefined) next.chat = input.chat;
  return next;
}

export function ensureAccount(h: Household, input: { id?: string; label: string; ownerId: string; shared?: boolean }): { household: Household; account: Account } {
  const existing = h.accounts.find((a) => a.id === input.id || a.label.toLowerCase() === input.label.toLowerCase());
  if (existing) return { household: h, account: existing };
  if (!h.members.some((m) => m.id === input.ownerId)) throw new ClawbackError(`Unknown member ${input.ownerId}.`, "bad_account");
  const next = structuredClone(h);
  const id = input.id ?? (input.label.toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "").slice(0, 24) || "account");
  const account: Account = { id, label: input.label, ownerId: input.ownerId, shared: input.shared ?? false };
  next.accounts.push(account);
  return { household: next, account };
}

// ---------------------------------------------------------------- flags and status

export function flagSignature(f: Flag): string {
  switch (f.type) {
    case "price_up":
      return `price_up:${f.on}:${f.toCents}`;
    case "duplicate":
      return `duplicate:${[...f.withIds].sort().join(",")}`;
    case "trial_turned_paid":
      return `trial_turned_paid:${f.trialOn}`;
    case "came_back":
      return `came_back:${f.restartedOn}`;
    case "maybe_stopped":
      return `maybe_stopped:${f.lastCharge}`;
    case "double_charge":
      return `double_charge:${f.on}`;
    case "zombie":
      return `zombie:${f.on}`;
    case "possible_trial":
      return `possible_trial:${f.on}`;
  }
}

const LIVE_STATUSES: SubStatus[] = ["active", "decide", "kept", "trial", "maybe_stopped"];
const CANCEL_STATUSES: SubStatus[] = ["cancel_claimed", "cancelled_unverified", "cancelled_verified", "zombie", "ended"];

/** Flags still waiting for the family: not acknowledged, and (for duplicates) every partner still live. */
export function openFlags(h: Household, s: Subscription): Flag[] {
  return s.flags.filter((f) => {
    if (s.ackFlags.includes(flagSignature(f))) return false;
    if (f.type === "duplicate") {
      if (CANCEL_STATUSES.includes(s.status)) return false;
      return f.withIds.every((id) => {
        const o = h.subscriptions.find((x) => x.id === id);
        return o !== undefined && !CANCEL_STATUSES.includes(o.status);
      });
    }
    return true;
  });
}

const DECISION_FLAGS: Flag["type"][] = ["trial_turned_paid", "came_back", "duplicate", "price_up", "possible_trial"];

/** Recompute the status of an item the family hasn't acted on, from its open flags. */
function refreshStatus(h: Household, s: Subscription): void {
  if (!["active", "decide", "maybe_stopped", "kept"].includes(s.status)) return;
  const open = openFlags(h, s);
  if (open.some((f) => DECISION_FLAGS.includes(f.type))) s.status = "decide";
  else if (open.some((f) => f.type === "maybe_stopped")) s.status = "maybe_stopped";
  else if (s.status !== "kept") s.status = "active";
}

function refreshAll(h: Household): void {
  for (const s of h.subscriptions) refreshStatus(h, s);
}

// ---------------------------------------------------------------- import and reconcile

export interface ImportSummary {
  ok: boolean;
  file: string;
  accountId: string;
  accountLabel: string;
  rowsRead: number;
  added: number;
  duplicates: number;
  rejected: RejectedRow[];
  coverage: { from: IsoDate; to: IsoDate } | null;
  /** Set when the date order can't be told: ask once, then import again with dayFirst. */
  needsDateOrder?: { message: string; samples: string[] };
  error?: string;
  newSubscriptionIds: string[];
  /** Unowned items nobody has been asked about yet. */
  needOwnerIds: string[];
  newFlags: { subId: string; flag: Flag }[];
  verifiedIds: string[];
  zombieIds: string[];
}

export interface ReconcileEvents {
  newSubscriptionIds: string[];
  newFlags: { subId: string; flag: Flag }[];
  verifiedIds: string[];
  zombieIds: string[];
}

export function importStatement(
  h: Household,
  input: { text: string; fileName: string; accountId: string; dayFirst?: boolean; now?: Date },
): { household: Household; summary: ImportSummary } {
  const now = input.now ?? new Date();
  const account = h.accounts.find((a) => a.id === input.accountId);
  if (!account) throw new ClawbackError(`Unknown account ${input.accountId}. Add it first.`, "bad_account");
  const base: ImportSummary = {
    ok: false,
    file: input.fileName,
    accountId: account.id,
    accountLabel: account.label,
    rowsRead: 0,
    added: 0,
    duplicates: 0,
    rejected: [],
    coverage: null,
    newSubscriptionIds: [],
    needOwnerIds: [],
    newFlags: [],
    verifiedIds: [],
    zombieIds: [],
  };
  const dayFirst = input.dayFirst ?? account.profile?.dayFirst;
  const parsed = parseStatement(input.text, {
    fileName: input.fileName,
    accountId: account.id,
    ...(dayFirst !== undefined ? { dayFirst } : {}),
    ...(account.profile?.debitSign ? { debitSign: account.profile.debitSign } : {}),
  });
  if (!parsed.ok) {
    if (parsed.reason === "needs_date_order") {
      return { household: h, summary: { ...base, needsDateOrder: { message: parsed.message, samples: parsed.samples } } };
    }
    return { household: h, summary: { ...base, error: parsed.message } };
  }

  const next = structuredClone(h);
  const acct = next.accounts.find((a) => a.id === account.id)!;
  acct.profile = parsed.profile;
  const known = new Set(next.transactions.map((t) => t.id));
  let added = 0;
  for (const t of parsed.transactions) {
    if (known.has(t.id)) continue;
    known.add(t.id);
    next.transactions.push(t);
    added++;
  }
  next.transactions.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.accountId.localeCompare(b.accountId)));
  const record: ImportRecord = {
    id: hashId(`${input.fileName}|${now.toISOString()}|${next.imports.length}`, 8),
    at: now.toISOString(),
    file: input.fileName,
    accountId: account.id,
    rowsRead: parsed.rowsRead,
    added,
    duplicates: parsed.transactions.length - added,
    rejected: parsed.rejected,
    coverage: parsed.coverage,
  };
  next.imports.push(record);
  const events = reconcile(next, todayOf(next, now), now);
  return {
    household: next,
    summary: {
      ...base,
      ok: true,
      rowsRead: parsed.rowsRead,
      added,
      duplicates: record.duplicates,
      rejected: parsed.rejected,
      coverage: parsed.coverage,
      ...events,
      // Only items the family hasn't been asked about yet; the Sunday check-in repeats the rest.
      needOwnerIds: next.subscriptions.filter((s) => s.ownerId === null && !s.askedOn && !CANCEL_STATUSES.includes(s.status)).map((s) => s.id),
    },
  };
}

export function coverageEnds(h: Household): Record<string, IsoDate> {
  const ends: Record<string, IsoDate> = {};
  for (const t of h.transactions) if (!ends[t.accountId] || t.date > ends[t.accountId]!) ends[t.accountId] = t.date;
  return ends;
}

/** Re-run detection over every transaction and fold the results into the household (mutates `h`). */
export function reconcile(h: Household, today: IsoDate, now: Date): ReconcileEvents {
  const events: ReconcileEvents = { newSubscriptionIds: [], newFlags: [], verifiedIds: [], zombieIds: [] };
  const ends = coverageEnds(h);
  const detected = detectAll({ transactions: h.transactions, accounts: h.accounts, coverageEnd: ends, merchantNames: h.merchantNames });
  const byKey = new Map(h.subscriptions.map((s) => [s.seriesKey, s]));
  const taken = new Set(h.subscriptions.map((s) => s.id));
  const keyToId = new Map<string, string>();

  for (const d of detected) {
    let sub = byKey.get(d.seriesKey);
    if (!sub) {
      // A trial the family logged in chat that now shows up on a statement.
      sub = h.subscriptions.find((s) => s.accountId === null && s.merchantKey === d.merchant.key && !byKey.has(s.seriesKey));
      if (sub) {
        sub.accountId = d.accountId;
        sub.seriesKey = d.seriesKey;
      }
    }
    if (!sub) {
      const account = h.accounts.find((a) => a.id === d.accountId)!;
      const id = shortId(d.seriesKey, taken);
      taken.add(id);
      sub = {
        id,
        seriesKey: d.seriesKey,
        accountId: d.accountId,
        merchantKey: d.merchant.key,
        displayName: d.merchant.displayName,
        nameSource: d.merchant.fromDictionary ? "dictionary" : "descriptor",
        category: d.merchant.category,
        kind: d.kind,
        cadence: d.cadence,
        amountCents: d.amountCents,
        monthlyEquivalentCents: d.monthlyEquivalentCents,
        firstCharge: d.firstCharge,
        lastCharge: d.lastCharge,
        nextExpected: d.nextExpected,
        confidence: d.confidence,
        ruleText: d.ruleText,
        ownerId: account.shared ? (d.merchant.household ? EVERYONE : null) : account.ownerId,
        claimedBy: null,
        cancelBy: null,
        trialStart: null,
        trialEnd: null,
        status: "active",
        flags: [],
        ackFlags: [],
        evidenceTxIds: [],
        history: [entry(today, now, null, "found", `Found on ${account.label}.`, "system")],
        watch: null,
        verifiedOn: null,
        avoided: false,
        alarmsSent: [],
        askedOn: null,
        escalatedOn: null,
        remindOn: null,
      };
      h.subscriptions.push(sub);
      byKey.set(sub.seriesKey, sub);
      events.newSubscriptionIds.push(sub.id);
    }
    keyToId.set(d.seriesKey, sub.id);
    applyDetection(sub, d);
  }

  // Duplicates need ids, so they come after every series has one.
  for (const d of detected) {
    const sub = h.subscriptions.find((s) => s.id === keyToId.get(d.seriesKey))!;
    const zombieFlags = sub.flags.filter((f) => f.type === "zombie");
    const before = new Set(sub.flags.map(flagSignature));
    const flags: Flag[] = [...d.flags];
    for (const reason of ["two-members", "two-plans"] as const) {
      const withIds = d.duplicateOf.filter((x) => x.reason === reason).map((x) => keyToId.get(x.seriesKey)!).filter(Boolean);
      if (withIds.length) flags.push({ type: "duplicate", withIds, reason });
    }
    sub.flags = [...flags, ...zombieFlags];
    for (const f of flags) if (!before.has(flagSignature(f))) events.newFlags.push({ subId: sub.id, flag: f });
  }

  checkWatches(h, today, now, events);
  refreshAll(h);
  return events;
}

function applyDetection(sub: Subscription, d: DetectedSeries): void {
  if (sub.nameSource === "dictionary" || sub.nameSource === "descriptor") {
    sub.displayName = d.merchant.displayName;
    sub.nameSource = d.merchant.fromDictionary ? "dictionary" : sub.nameSource;
  }
  sub.category = d.merchant.category;
  if (sub.kind !== "trial" || d.kind !== "trial") sub.kind = sub.trialStart ? "trial" : d.kind;
  sub.cadence = d.cadence;
  sub.amountCents = d.amountCents;
  sub.monthlyEquivalentCents = d.monthlyEquivalentCents;
  sub.firstCharge = d.firstCharge;
  sub.lastCharge = d.lastCharge;
  sub.nextExpected = d.nextExpected;
  sub.confidence = d.confidence;
  sub.ruleText = d.ruleText;
  sub.evidenceTxIds = d.evidenceTxIds;
}

/** Verification and zombies: did a cancelled item really stop charging? */
function checkWatches(h: Household, today: IsoDate, now: Date, events: ReconcileEvents): void {
  const ends = coverageEnds(h);
  for (const s of h.subscriptions) {
    if (!s.watch || !["cancelled_unverified", "cancelled_verified"].includes(s.status)) continue;
    const watch = s.watch;
    const charge = h.transactions.find(
      (t) =>
        watch.accountIds.includes(t.accountId) &&
        t.amountCents > 0 &&
        t.date > watch.since &&
        identifyMerchant(t.descriptorRaw).key === s.merchantKey,
    );
    if (charge) {
      s.status = "zombie";
      s.flags.push({ type: "zombie", on: charge.date, cents: charge.amountCents, afterCancelledOn: watch.since });
      if (!s.evidenceTxIds.includes(charge.id)) s.evidenceTxIds.push(charge.id);
      s.verifiedOn = null;
      s.history.push(entry(today, now, null, "zombie", `Charged ${(charge.amountCents / 100).toFixed(2)} on ${formatDay(charge.date)} after it was marked cancelled on ${formatDay(watch.since)}.`, "system"));
      events.zombieIds.push(s.id);
      continue;
    }
    if (s.status !== "cancelled_unverified") continue;
    const proofDay = addDays(watch.expectedOn, VERIFY_GRACE_DAYS);
    const covered = watch.accountIds.length > 0 && watch.accountIds.every((a) => (ends[a] ?? "") >= proofDay);
    if (today >= proofDay && covered) {
      s.status = "cancelled_verified";
      s.verifiedOn = today;
      s.history.push(entry(today, now, null, "verified", `No charge on or after ${formatDay(watch.expectedOn)}: the statements prove it stopped.`, "system"));
      events.verifiedIds.push(s.id);
    }
  }
}

// ---------------------------------------------------------------- family actions

export type DecideAction = "keep" | "cancel" | "claim" | "done" | "snooze" | "resub" | "stillon" | "ended";

export interface Actor {
  memberId: string | null;
  via: HistoryEntry["via"];
}

export function setOwner(h: Household, input: { subId: string; ownerId: string; actor: Actor; now?: Date }): { household: Household; sub: Subscription } {
  const now = input.now ?? new Date();
  const next = structuredClone(h);
  const s = findSub(next, input.subId);
  if (input.ownerId !== EVERYONE && !next.members.some((m) => m.id === input.ownerId)) {
    throw new ClawbackError(`Unknown member ${input.ownerId}.`, "bad_member");
  }
  s.ownerId = input.ownerId;
  const day = todayOf(next, now);
  s.history.push(entry(day, now, input.actor.memberId, "owner", `Owner set to ${memberName(next, input.ownerId)}.`, input.actor.via));
  return { household: next, sub: s };
}

export function decide(
  h: Household,
  input: { subId: string; action: DecideAction; actor: Actor; assigneeId?: string; now?: Date },
): { household: Household; sub: Subscription; note: string } {
  const now = input.now ?? new Date();
  const next = structuredClone(h);
  const s = findSub(next, input.subId);
  const day = todayOf(next, now);
  const who = memberName(next, input.actor.memberId);
  let note: string;
  const ackAll = () => {
    for (const f of s.flags) {
      const sig = flagSignature(f);
      if (!s.ackFlags.includes(sig)) s.ackFlags.push(sig);
    }
  };
  switch (input.action) {
    case "keep": {
      if (s.status === "cancelled_verified") throw new ClawbackError(`${s.displayName} is already cancelled and verified.`, "bad_transition");
      ackAll();
      // Keeping one of a duplicate pair settles the question for the partners too.
      for (const f of s.flags) {
        if (f.type !== "duplicate") continue;
        for (const id of f.withIds) {
          const o = next.subscriptions.find((x) => x.id === id);
          if (!o) continue;
          for (const of of o.flags) {
            if (of.type === "duplicate" && of.withIds.includes(s.id) && !o.ackFlags.includes(flagSignature(of))) o.ackFlags.push(flagSignature(of));
          }
        }
      }
      s.status = "kept";
      s.claimedBy = null;
      s.watch = null;
      note = `${who} decided to keep ${s.displayName}.`;
      break;
    }
    case "cancel":
    case "claim": {
      if (["cancelled_unverified", "cancelled_verified", "ended"].includes(s.status)) {
        throw new ClawbackError(`${s.displayName} is already marked cancelled.`, "bad_transition");
      }
      const assignee = input.assigneeId ?? input.actor.memberId;
      if (!assignee || !next.members.some((m) => m.id === assignee)) throw new ClawbackError("Who will cancel it?", "needs_member");
      s.status = "cancel_claimed";
      s.claimedBy = assignee;
      ackAll();
      const by = s.cancelBy ? ` by ${formatDay(s.cancelBy)}` : "";
      note =
        assignee === input.actor.memberId
          ? `${who} will cancel ${s.displayName}${by}.`
          : `${who} asked ${memberName(next, assignee)} to cancel ${s.displayName}${by}.`;
      break;
    }
    case "done": {
      if (["cancelled_unverified", "cancelled_verified"].includes(s.status)) {
        throw new ClawbackError(`${s.displayName} is already marked cancelled.`, "bad_transition");
      }
      const wasTrial = s.status === "trial" || (s.kind === "trial" && s.trialEnd !== null && day < s.trialEnd);
      s.claimedBy = s.claimedBy ?? input.actor.memberId;
      s.status = "cancelled_unverified";
      let expectedOn: IsoDate;
      if (s.kind === "trial" && s.trialEnd && s.trialEnd > day) expectedOn = s.trialEnd;
      else {
        expectedOn = s.nextExpected ?? addDays(day, 30);
        let guard = 0;
        while (expectedOn <= day && guard++ < 60) expectedOn = nextExpectedDate(expectedOn, s.cadence);
      }
      s.avoided = wasTrial;
      s.watch = {
        since: day,
        expectedOn,
        accountIds: s.accountId ? [s.accountId] : next.accounts.map((a) => a.id),
      };
      ackAll();
      note = `${who} cancelled ${s.displayName}. ClawBack will check the statement after ${formatDay(expectedOn)}.`;
      break;
    }
    case "snooze": {
      s.remindOn = addDays(day, 1);
      note = `OK, ClawBack will remind you about ${s.displayName} tomorrow.`;
      break;
    }
    case "resub": {
      for (const f of s.flags) if (f.type === "came_back") s.ackFlags.push(flagSignature(f));
      if (s.status !== "kept") s.status = "active";
      note = `${who} says the family re-subscribed to ${s.displayName}.`;
      break;
    }
    case "stillon": {
      for (const f of s.flags) if (f.type === "maybe_stopped") s.ackFlags.push(flagSignature(f));
      s.status = "kept";
      note = `${who} says ${s.displayName} should still be on. Worth checking the card it's billed to.`;
      break;
    }
    case "ended": {
      ackAll();
      s.status = "ended";
      note = `${who} says ${s.displayName} was already cancelled. It's off the list.`;
      break;
    }
  }
  s.askedOn = null;
  s.escalatedOn = null;
  s.history.push(entry(day, now, input.actor.memberId, input.action, note, input.actor.via));
  refreshAll(next);
  return { household: next, sub: s, note };
}

export function markAsked(h: Household, subIds: string[], day: IsoDate): Household {
  const next = structuredClone(h);
  for (const id of subIds) {
    const s = next.subscriptions.find((x) => x.id === id);
    if (s && !s.askedOn) s.askedOn = day;
  }
  return next;
}

// ---------------------------------------------------------------- trials logged in chat

export interface LogTrialInput {
  /** The service, in the person's words or as printed on a receipt. */
  service: string;
  /** When it started, in the person's words: "today", "Dec 19". */
  start: string;
  /** How long, in the person's words: "7 days", "1 month". */
  length: string;
  /** The price after the trial, in the person's words: "$13.99/mo". */
  price?: string;
  memberId: string;
  /** When given (a forwarded receipt), every snippet above must appear in it word for word. */
  sourceText?: string;
  actor: Actor;
  now?: Date;
}

export function logTrial(h: Household, input: LogTrialInput): { household: Household; sub: Subscription; note: string } {
  const now = input.now ?? new Date();
  const day = todayOf(h, now);
  if (input.sourceText !== undefined) {
    const src = input.sourceText.replace(/\s+/gu, " ").toLowerCase();
    for (const [label, snippet] of [["service", input.service], ["start", input.start], ["length", input.length], ["price", input.price]] as const) {
      if (snippet && !src.includes(snippet.replace(/\s+/gu, " ").toLowerCase())) {
        throw new ClawbackError(`The ${label} "${snippet}" isn't in the receipt word for word.`, "evidence_mismatch");
      }
    }
  }
  const start = parseDateWords(input.start, day);
  if (!start) throw new ClawbackError(`I can't read "${input.start}" as a date.`, "bad_date");
  if (start > addDays(day, 1)) throw new ClawbackError(`${formatDay(start)} is in the future. When did the trial start?`, "bad_date");
  const length = parseLengthWords(input.length);
  if (!length) throw new ClawbackError(`I can't read "${input.length}" as a trial length.`, "bad_length");
  const trialEnd = addLength(start, length);
  const priceCents: Cents = input.price ? (parseMoneyWords(input.price) ?? 0) : 0;
  const cadence: Cadence = input.price && /year|yr|annual/iu.test(input.price) ? "annual" : /week|wk/iu.test(input.price ?? "") ? "weekly" : "monthly";
  if (!h.members.some((m) => m.id === input.memberId)) throw new ClawbackError(`Unknown member ${input.memberId}.`, "bad_member");

  const svc = lookupService(input.service);
  const key = svc?.id ?? identifyMerchant(input.service).key;
  const next = structuredClone(h);
  const existing = next.subscriptions.find((s) => s.merchantKey === key && s.kind === "trial" && s.trialStart === start);
  if (existing) return { household: h, sub: existing, note: `${existing.displayName} trial is already logged. Cancel by ${formatDay(existing.cancelBy!)}.` };
  const taken = new Set(next.subscriptions.map((s) => s.id));
  const seriesKey = `trial|${key}|${start}`;
  const cancelBy = addDays(trialEnd, -1);
  const name = svc?.name ?? input.service.trim().replace(/\s+/gu, " ").slice(0, 40);
  const sub: Subscription = {
    id: shortId(seriesKey, taken),
    seriesKey,
    accountId: null,
    merchantKey: key,
    displayName: name,
    nameSource: svc ? "dictionary" : "user",
    category: svc?.category ?? "other",
    kind: "trial",
    cadence,
    amountCents: priceCents,
    monthlyEquivalentCents: monthlyEquivalent(priceCents, cadence),
    firstCharge: null,
    lastCharge: null,
    nextExpected: trialEnd,
    confidence: "high",
    ruleText: `Trial logged by ${memberName(next, input.actor.memberId ?? input.memberId)}: started ${formatDay(start)}, ${input.length.trim()}.`,
    ownerId: input.memberId,
    claimedBy: null,
    cancelBy,
    trialStart: start,
    trialEnd,
    status: "trial",
    flags: [],
    ackFlags: [],
    evidenceTxIds: [],
    history: [],
    watch: null,
    verifiedOn: null,
    avoided: false,
    alarmsSent: [],
    askedOn: null,
    escalatedOn: null,
    remindOn: null,
  };
  const note = `${name} trial logged. It turns paid ${formatDay(trialEnd)}${priceCents ? ` at ${formatMoney(priceCents)}` : ""}. Cancel by ${formatDay(cancelBy)}.`;
  sub.history.push(entry(day, now, input.actor.memberId, "trial", note, input.actor.via));
  next.subscriptions.push(sub);
  return { household: next, sub, note };
}

// ---------------------------------------------------------------- merchant names

export function nameMerchant(
  h: Household,
  input: { subId: string; name: string; evidenceQuote: string; source: "ai-checked" | "user"; actor: Actor; now?: Date },
): { household: Household; sub: Subscription } {
  const now = input.now ?? new Date();
  const sub = findSub(h, input.subId);
  const tx = h.transactions.find((t) => sub.evidenceTxIds.includes(t.id));
  if (!tx) throw new ClawbackError("This item has no statement line to check the name against.", "no_evidence");
  if (input.source === "ai-checked") {
    const v = validateProposedName(tx.descriptorRaw, input.name, input.evidenceQuote);
    if (!v.ok) throw new ClawbackError(v.reason, "name_rejected");
  }
  const next = structuredClone(h);
  next.merchantNames[sub.merchantKey] = { name: input.name.trim(), source: input.source };
  for (const s of next.subscriptions) {
    if (s.merchantKey !== sub.merchantKey) continue;
    s.displayName = input.name.trim();
    s.nameSource = input.source;
  }
  const s = findSub(next, input.subId);
  s.history.push(entry(todayOf(next, now), now, input.actor.memberId, "named", `Named "${input.name.trim()}" from "${input.evidenceQuote}".`, input.actor.via));
  return { household: next, sub: s };
}

// ---------------------------------------------------------------- totals

export interface Totals {
  foundCount: number;
  payingCount: number;
  monthlyCents: Cents;
  yearlyCents: Cents;
  leaksYearlyCents: Cents;
  leaks: { subId: string; reason: string; yearlyCents: Cents }[];
  clawedBackYearlyCents: Cents;
  clawedBack: { subId: string; yearlyCents: Cents; avoided: boolean }[];
  needOwner: number;
  needDecision: number;
}

const PAYING: SubStatus[] = ["active", "decide", "kept", "cancel_claimed", "zombie"];

export function totals(h: Household): Totals {
  const subs = h.subscriptions;
  const paying = subs.filter((s) => PAYING.includes(s.status));
  const monthly = paying.reduce((a, s) => a + s.monthlyEquivalentCents, 0);
  const leaks: Totals["leaks"] = [];
  for (const s of subs) {
    const yearly = s.monthlyEquivalentCents * 12;
    const open = openFlags(h, s);
    const has = (t: Flag["type"]) => open.some((f) => f.type === t);
    let leak: { reason: string; yearlyCents: Cents } | null = null;
    if (s.status === "zombie") leak = { reason: "charged again after it was cancelled", yearlyCents: yearly };
    else if (s.status === "cancel_claimed" || s.status === "cancelled_unverified") leak = { reason: "marked to cancel", yearlyCents: yearly };
    else if (has("came_back")) leak = { reason: "came back after stopping", yearlyCents: yearly };
    else if (has("trial_turned_paid")) leak = { reason: "trial turned paid", yearlyCents: yearly };
    else if (has("duplicate")) {
      const dup = open.find((f): f is Extract<Flag, { type: "duplicate" }> => f.type === "duplicate")!;
      const partners = dup.withIds.map((id) => subs.find((x) => x.id === id)!).filter(Boolean);
      const cheapest = [s, ...partners].sort((a, b) => a.monthlyEquivalentCents - b.monthlyEquivalentCents || a.id.localeCompare(b.id))[0]!;
      if (cheapest.id === s.id) leak = { reason: "paid twice in the household", yearlyCents: yearly };
    } else if (has("price_up")) {
      const p = open.find((f): f is Extract<Flag, { type: "price_up" }> => f.type === "price_up")!;
      leak = { reason: "price went up", yearlyCents: monthlyEquivalent(p.toCents - p.fromCents, s.cadence) * 12 };
    }
    if (leak && leak.yearlyCents > 0) leaks.push({ subId: s.id, ...leak });
  }
  const clawed = subs
    .filter((s) => s.status === "cancelled_verified")
    .map((s) => ({ subId: s.id, yearlyCents: s.monthlyEquivalentCents * 12, avoided: s.avoided }));
  return {
    foundCount: subs.filter((s) => s.status !== "ended").length,
    payingCount: paying.length,
    monthlyCents: monthly,
    yearlyCents: monthly * 12,
    leaksYearlyCents: leaks.reduce((a, l) => a + l.yearlyCents, 0),
    leaks,
    clawedBackYearlyCents: clawed.reduce((a, c) => a + c.yearlyCents, 0),
    clawedBack: clawed,
    needOwner: subs.filter((s) => s.ownerId === null && !CANCEL_STATUSES.includes(s.status)).length,
    needDecision: subs.filter((s) => s.status === "decide" || s.status === "maybe_stopped").length,
  };
}

// ---------------------------------------------------------------- what's due today

export type DueItem =
  | { kind: "trial_alarm"; subId: string; daysLeft: number; snoozed: boolean }
  | { kind: "claim_reminder"; subId: string; daysLeft: number }
  | { kind: "escalation"; subId: string; toMemberId: string }
  | { kind: "verified"; subId: string }
  | { kind: "zombie"; subId: string };

/** Alarms, escalations and verification results due today. Marks them sent. */
export function runDue(h: Household, now: Date = new Date()): { household: Household; due: DueItem[] } {
  const next = structuredClone(h);
  const today = todayOf(next, now);
  const events: ReconcileEvents = { newSubscriptionIds: [], newFlags: [], verifiedIds: [], zombieIds: [] };
  checkWatches(next, today, now, events);
  refreshAll(next);
  const due: DueItem[] = [
    ...events.zombieIds.map((subId) => ({ kind: "zombie" as const, subId })),
    ...events.verifiedIds.map((subId) => ({ kind: "verified" as const, subId })),
  ];
  for (const s of next.subscriptions) {
    if (!s.cancelBy || !["trial", "cancel_claimed"].includes(s.status)) continue;
    if (today > s.cancelBy) continue;
    const daysLeft = diffDays(today, s.cancelBy);
    const dueOffsets = next.settings.alarmLeadDays.filter((k) => daysLeft <= k);
    const fresh = dueOffsets.map((k) => addDays(s.cancelBy!, -k)).filter((d) => !s.alarmsSent.includes(d));
    const snoozed = s.remindOn !== null && s.remindOn <= today;
    if (fresh.length === 0 && !snoozed) continue;
    s.alarmsSent.push(...fresh);
    s.remindOn = null;
    if (s.status === "cancel_claimed") due.push({ kind: "claim_reminder", subId: s.id, daysLeft });
    else {
      due.push({ kind: "trial_alarm", subId: s.id, daysLeft, snoozed: snoozed && fresh.length === 0 });
      if (!s.askedOn) s.askedOn = today;
    }
  }
  const escalateDays = Math.max(1, Math.ceil(next.settings.escalateAfterHours / 24));
  const escalateTo = next.settings.escalateTo;
  for (const s of next.subscriptions) {
    if (!escalateTo || !s.askedOn || s.escalatedOn) continue;
    if (!["decide", "trial"].includes(s.status)) continue;
    if (diffDays(s.askedOn, today) < escalateDays) continue;
    s.escalatedOn = today;
    due.push({ kind: "escalation", subId: s.id, toMemberId: escalateTo });
  }
  return { household: next, due };
}

/** Demo clock: set or clear the date ClawBack treats as today. */
export function setDemoToday(h: Household, day: IsoDate | null, now: Date = new Date()): { household: Household; events: ReconcileEvents } {
  if (!h.settings.demoMode) throw new ClawbackError("The demo clock only works in demo mode.", "demo_off");
  const next = structuredClone(h);
  if (day) next.settings.demoToday = day;
  else delete next.settings.demoToday;
  const events: ReconcileEvents = { newSubscriptionIds: [], newFlags: [], verifiedIds: [], zombieIds: [] };
  checkWatches(next, todayOf(next, now), now, events);
  refreshAll(next);
  return { household: next, events };
}

export { EVERYONE };
