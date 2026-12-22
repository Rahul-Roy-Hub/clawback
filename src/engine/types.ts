// Shared types for the ClawBack engine. Pure data: no OpenClaw imports here.

/** Money is always an integer number of cents. */
export type Cents = number;
/** Calendar dates are ISO strings: YYYY-MM-DD. */
export type IsoDate = string;
/** Timestamps are ISO strings with time: 2026-12-19T18:00:00.000Z. */
export type IsoTime = string;

export const EVERYONE = "everyone" as const;

export interface Member {
  id: string;
  name: string;
  role: "adult" | "teen";
  telegramUserId?: string;
}

export interface Settings {
  currency: "USD";
  timeZone: string;
  alarmLeadDays: number[];
  escalateAfterHours: number;
  escalateTo?: string;
  redactAmountsInGroup: boolean;
  /** Demo clock. When set, "today" is this date. */
  demoToday?: IsoDate;
  demoMode: boolean;
}

export interface CsvProfile {
  delimiter: "," | ";" | "\t";
  headerLine: number;
  dateColumn: string;
  descriptionColumn: string;
  amountColumn?: string;
  debitColumn?: string;
  creditColumn?: string;
  /** How debits appear in a single amount column. */
  debitSign?: "negative" | "positive";
  dayFirst?: boolean;
}

export interface Account {
  id: string;
  label: string;
  ownerId: string;
  /** A shared account pays for several people, so ClawBack asks whose each charge is. */
  shared: boolean;
  profile?: CsvProfile;
}

export interface Transaction {
  /** Hash of account, date, descriptor, amount and occurrence: overlapping imports de-duplicate. */
  id: string;
  accountId: string;
  date: IsoDate;
  descriptorRaw: string;
  /** Debits are positive, credits negative. */
  amountCents: Cents;
  currency: "USD";
  sourceFile: string;
  sourceLine: number;
}

export interface RejectedRow {
  file: string;
  line: number;
  raw: string;
  reason: string;
}

export type Cadence = "weekly" | "4-weekly" | "monthly" | "annual";
export type SubKind = "recurring" | "annual" | "trial";
export type Confidence = "high" | "medium" | "low";
export type NameSource = "dictionary" | "descriptor" | "ai-checked" | "user";

export type SubStatus =
  | "active"
  | "trial"
  | "decide"
  | "cancel_claimed"
  | "cancelled_unverified"
  | "cancelled_verified"
  | "kept"
  | "zombie"
  | "maybe_stopped"
  | "ended";

export type Flag =
  | { type: "price_up"; fromCents: Cents; toCents: Cents; on: IsoDate }
  | { type: "duplicate"; withIds: string[]; reason: "two-members" | "two-plans" }
  | { type: "trial_turned_paid"; trialOn: IsoDate; trialCents: Cents; paidOn: IsoDate; paidCents: Cents }
  | { type: "came_back"; stoppedAfter: IsoDate; restartedOn: IsoDate; missedCycles: number }
  | { type: "maybe_stopped"; lastCharge: IsoDate; since: IsoDate }
  | { type: "possible_trial"; on: IsoDate; cents: Cents }
  | { type: "double_charge"; on: IsoDate; txIds: string[] }
  | { type: "zombie"; on: IsoDate; cents: Cents; afterCancelledOn: IsoDate };

export type FlagType = Flag["type"];

export interface HistoryEntry {
  at: IsoTime;
  /** The day it happened on the household's (possibly demo) clock. */
  day: IsoDate;
  byMemberId: string | null;
  action: string;
  note: string;
  via: "chat" | "page" | "system" | "demo-override";
}

export interface Subscription {
  /** 5 characters, so Telegram callback values stay under 62 bytes. */
  id: string;
  /** Stable identity across re-imports. */
  seriesKey: string;
  accountId: string | null;
  merchantKey: string;
  displayName: string;
  nameSource: NameSource;
  category: string;
  kind: SubKind;
  cadence: Cadence;
  amountCents: Cents;
  monthlyEquivalentCents: Cents;
  firstCharge: IsoDate | null;
  lastCharge: IsoDate | null;
  nextExpected: IsoDate | null;
  confidence: Confidence;
  ruleText: string;
  ownerId: string | null;
  claimedBy: string | null;
  /** For trials: the last safe day to cancel. */
  cancelBy: IsoDate | null;
  trialStart: IsoDate | null;
  trialEnd: IsoDate | null;
  status: SubStatus;
  flags: Flag[];
  /** Signatures of flags the family has dealt with ("keep", "we re-subscribed"). */
  ackFlags: string[];
  evidenceTxIds: string[];
  history: HistoryEntry[];
  /** Set when a cancellation is marked done: what to watch for. */
  watch: { since: IsoDate; expectedOn: IsoDate; accountIds: string[] } | null;
  /** Set once a statement proves the charge stopped. */
  verifiedOn: IsoDate | null;
  /** True when a trial was cancelled before its first paid charge. */
  avoided: boolean;
  alarmsSent: IsoDate[];
  /** The household day ClawBack last asked the family about this item. */
  askedOn: IsoDate | null;
  escalatedOn: IsoDate | null;
  remindOn: IsoDate | null;
}

export interface ImportRecord {
  id: string;
  at: IsoTime;
  file: string;
  accountId: string;
  rowsRead: number;
  added: number;
  duplicates: number;
  rejected: RejectedRow[];
  coverage: { from: IsoDate; to: IsoDate } | null;
}

export interface Household {
  version: 1;
  members: Member[];
  accounts: Account[];
  settings: Settings;
  chat: { channel: string; target: string; sessionKey?: string } | null;
  transactions: Transaction[];
  subscriptions: Subscription[];
  imports: ImportRecord[];
  /** Demo-only "acting as" override. */
  actingAs: string | null;
  /** Merchant names the family or the agent confirmed, keyed by merchant key. */
  merchantNames: Record<string, { name: string; source: NameSource }>;
}
