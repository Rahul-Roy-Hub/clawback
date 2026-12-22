import { addDays, diffDays, formatDay, formatShortDate } from "../engine/dates.js";
import { formatMoney, formatMoneyRound } from "../engine/money.js";
import type { DecideAction, Household, Overview, SubView } from "./api.js";

// Pure view logic for the dashboard: labels, filters, the timeline and which
// actions an item offers. No React here, so it is unit-tested directly.

export const money = formatMoney;
export const moneyRound = formatMoneyRound;
export const longDay = formatDay;
export const shortDay = formatShortDate;
export { addDays, diffDays };

export const CADENCE_UNIT: Record<SubView["cadence"], string> = {
  weekly: "week",
  "4-weekly": "4 weeks",
  monthly: "month",
  annual: "year",
};

export function memberLabel(h: Household | null, id: string | null | undefined): string {
  if (!id) return "No owner yet";
  if (id === "everyone") return "Everyone";
  return h?.members.find((m) => m.id === id)?.name ?? id;
}

export function initials(name: string): string {
  const words = name
    .replace(/[^\p{L}\p{N} ]+/gu, " ")
    .split(/\s+/u)
    .filter(Boolean);
  const letters = words.length > 1 ? `${words[0]![0]}${words[1]![0]}` : (words[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
}

// ---------------------------------------------------------------- status

export type Tone = "neutral" | "good" | "warn" | "serious" | "critical" | "info";
export type IconName = "dot" | "check" | "alert" | "clock" | "hand" | "help" | "hourglass" | "heart" | "pause" | "minus";

export interface StatusInfo {
  label: string;
  tone: Tone;
  icon: IconName;
}

export function statusInfo(s: SubView, h: Household | null): StatusInfo {
  switch (s.status) {
    case "active":
      return { label: "Active", tone: "neutral", icon: "dot" };
    case "trial": {
      const d = s.daysToCancelBy;
      const label = d === null ? "Free trial" : d < 0 ? "Trial over" : d === 0 ? "Trial · cancel today" : `Trial · ${d} day${d === 1 ? "" : "s"} left`;
      return { label, tone: d !== null && d <= 2 ? "serious" : "warn", icon: "clock" };
    }
    case "decide":
      return { label: "Needs a decision", tone: "warn", icon: "help" };
    case "cancel_claimed":
      return { label: `${memberLabel(h, s.claimedBy)} to cancel`, tone: "info", icon: "hand" };
    case "cancelled_unverified":
      return { label: "Cancelled · checking", tone: "info", icon: "hourglass" };
    case "cancelled_verified":
      return { label: s.avoided ? "Trial avoided" : "Verified cancelled", tone: "good", icon: "check" };
    case "kept":
      return { label: "Kept", tone: "neutral", icon: "heart" };
    case "zombie":
      return { label: "Charged after cancel", tone: "critical", icon: "alert" };
    case "maybe_stopped":
      return { label: "Maybe stopped?", tone: "info", icon: "pause" };
    case "ended":
      return { label: "Ended", tone: "neutral", icon: "minus" };
  }
}

export const FLAG_LABEL: Record<string, string> = {
  price_up: "Price went up",
  duplicate: "Paying twice",
  trial_turned_paid: "Trial turned paid",
  came_back: "Came back",
  maybe_stopped: "No recent charge",
  possible_trial: "Possible trial",
  double_charge: "Double charge",
  zombie: "Charged after cancel",
};

const CLOSED: SubView["status"][] = ["cancelled_unverified", "cancelled_verified", "ended"];

/** Items waiting on a person: no owner, a decision, a running trial or a zombie. */
export function needsYou(s: SubView): boolean {
  if (CLOSED.includes(s.status)) return false;
  return s.status === "decide" || s.status === "trial" || s.status === "zombie" || s.ownerId === null;
}

/** Still costing money each month (for the "paying for" total and sorting). */
export function isPaying(s: SubView): boolean {
  return !CLOSED.includes(s.status) && s.status !== "trial";
}

// ---------------------------------------------------------------- filters

export type StatusFilter = "all" | "needs_you" | "trials" | "cancelling" | "cancelled" | "kept" | "problems";
export const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "needs_you", label: "Needs you" },
  { value: "trials", label: "Free trials" },
  { value: "cancelling", label: "Being cancelled" },
  { value: "cancelled", label: "Cancelled" },
  { value: "kept", label: "Kept" },
  { value: "problems", label: "Charged after cancel" },
];

export type SortKey = "cost" | "next" | "name";
export const SORTS: { value: SortKey; label: string }[] = [
  { value: "cost", label: "Cost, highest first" },
  { value: "next", label: "Next date" },
  { value: "name", label: "Name" },
];

export interface Filters {
  owner: string; // "all" | "none" | "everyone" | member id
  status: StatusFilter;
  flag: string; // "all" | flag type
  sort: SortKey;
}

export const DEFAULT_FILTERS: Filters = { owner: "all", status: "all", flag: "all", sort: "cost" };

function matchesStatus(s: SubView, f: StatusFilter): boolean {
  switch (f) {
    case "all":
      return s.status !== "ended";
    case "needs_you":
      return needsYou(s);
    case "trials":
      return s.status === "trial" || s.kind === "trial";
    case "cancelling":
      return s.status === "cancel_claimed" || s.status === "cancelled_unverified";
    case "cancelled":
      return s.status === "cancelled_verified" || s.status === "cancelled_unverified" || s.status === "ended";
    case "kept":
      return s.status === "kept";
    case "problems":
      return s.status === "zombie";
  }
}

/** The next date worth knowing about for an item, if any. */
export function nextDate(s: SubView): string | null {
  if (s.status === "cancelled_unverified") return s.proofOn;
  if (s.status === "trial" || s.status === "cancel_claimed") return s.cancelBy ?? s.nextExpected;
  if (CLOSED.includes(s.status)) return null;
  return s.nextExpected;
}

export function applyFilters(list: SubView[], f: Filters): SubView[] {
  const out = list.filter(
    (s) =>
      matchesStatus(s, f.status) &&
      (f.owner === "all" || (f.owner === "none" ? s.ownerId === null : s.ownerId === f.owner)) &&
      (f.flag === "all" || s.flags.includes(f.flag)),
  );
  const byName = (a: SubView, b: SubView) => a.name.localeCompare(b.name);
  if (f.sort === "name") return out.sort(byName);
  if (f.sort === "next")
    return out.sort((a, b) => (nextDate(a) ?? "9999").localeCompare(nextDate(b) ?? "9999") || byName(a, b));
  return out.sort((a, b) => Number(isPaying(b)) - Number(isPaying(a)) || b.monthlyCents - a.monthlyCents || byName(a, b));
}

// ---------------------------------------------------------------- timeline

export type TimelineKind = "renewal" | "cancel_by" | "proof";

export const TIMELINE_KINDS: { kind: TimelineKind; label: string; color: string; verb: string }[] = [
  { kind: "renewal", label: "Renewals", color: "k1", verb: "renews" },
  { kind: "cancel_by", label: "Cancel by", color: "k2", verb: "cancel by" },
  { kind: "proof", label: "Proof checks", color: "k3", verb: "statement can prove the cancellation from" },
];

export interface TimelineEvent {
  kind: TimelineKind;
  date: string;
  /** Days from today, 0 to `days`. */
  offset: number;
  subId: string;
  name: string;
  amountCents: number;
}

export function timelineEvents(o: Pick<Overview, "today" | "subscriptions">, days = 30): TimelineEvent[] {
  const end = addDays(o.today, days);
  const inWindow = (d: string | null): d is string => d !== null && d >= o.today && d <= end;
  const out: TimelineEvent[] = [];
  const push = (kind: TimelineKind, s: SubView, date: string) =>
    out.push({ kind, date, offset: diffDays(o.today, date), subId: s.id, name: s.name, amountCents: s.amountCents });
  for (const s of o.subscriptions) {
    const renews = ["active", "decide", "kept", "zombie", "maybe_stopped"].includes(s.status) || (s.status === "cancel_claimed" && !s.cancelBy);
    if (renews && inWindow(s.nextExpected)) push("renewal", s, s.nextExpected);
    if (["trial", "cancel_claimed", "decide"].includes(s.status) && inWindow(s.cancelBy)) push("cancel_by", s, s.cancelBy);
    if (s.status === "cancelled_unverified" && inWindow(s.proofOn)) push("proof", s, s.proofOn);
  }
  const order = (k: TimelineKind) => TIMELINE_KINDS.findIndex((x) => x.kind === k);
  return out.sort((a, b) => a.date.localeCompare(b.date) || order(a.kind) - order(b.kind) || a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------- actions

export interface PageAction {
  action: DecideAction;
  label: string;
  primary?: boolean;
  /** Cancel needs someone to do it. */
  needsAssignee?: boolean;
}

export function actionsFor(s: SubView): PageAction[] {
  switch (s.status) {
    case "cancelled_verified":
    case "ended":
      return [];
    case "cancelled_unverified":
      return [{ action: "keep", label: "We kept it after all" }];
    case "cancel_claimed":
      return [
        { action: "done", label: "Mark cancelled", primary: true },
        { action: "keep", label: "Keep it" },
      ];
    case "zombie":
      return [
        { action: "cancel", label: "Cancel it again", primary: true, needsAssignee: true },
        { action: "resub", label: "We re-subscribed" },
      ];
    case "maybe_stopped":
      return [
        { action: "ended", label: "It ended", primary: true },
        { action: "stillon", label: "It's still on" },
      ];
    default: {
      const out: PageAction[] = [{ action: "cancel", label: "Cancel it", primary: s.status !== "kept", needsAssignee: true }];
      if (s.status !== "kept") out.push({ action: "keep", label: "Keep" });
      out.push({ action: "done", label: "Already cancelled" });
      if (s.flags.includes("came_back")) out.push({ action: "resub", label: "We re-subscribed" });
      return out;
    }
  }
}

export function historyWho(h: Household | null, entry: { byMemberId: string | null; via: string }): string {
  const name = entry.byMemberId ? memberLabel(h, entry.byMemberId) : "ClawBack";
  const where = entry.via === "page" ? "dashboard" : entry.via === "chat" ? "chat" : entry.via === "demo-override" ? "demo" : null;
  return where ? `${name} · ${where}` : name;
}
