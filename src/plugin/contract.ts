import { Type, type TSchema } from "typebox";
import { defineFeatureContract } from "openclaw/plugin-sdk/feature-contract";

// One contract for the agent tools, the ClawBack page and the button handler.
// Inputs carry the family's own words; every number in a reply comes from code.

const Nullable = <T extends TSchema>(t: T) => Type.Union([t, Type.Null()]);
const SubId = Type.String({ pattern: "^[a-z][a-z0-9]{4}$", description: "The 5-character id ClawBack gave the subscription." });
const MemberId = Type.String({ pattern: "^[a-z][a-z0-9-]{0,23}$" });
const IsoDate = Type.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" });
const Words = (max: number, description: string) => Type.String({ minLength: 1, maxLength: max, description });

const Status = Type.Enum(["active", "trial", "decide", "cancel_claimed", "cancelled_unverified", "cancelled_verified", "kept", "zombie", "maybe_stopped", "ended"],
);
const FlagType = Type.Enum(["price_up", "duplicate", "trial_turned_paid", "came_back", "maybe_stopped", "possible_trial", "double_charge", "zombie"],
);
const Cadence = Type.Enum(["weekly", "4-weekly", "monthly", "annual"]);

const Delivery = Type.Object({
  posted: Type.Integer({ description: "Messages ClawBack posted to the family chat itself." }),
  messages: Type.Array(Type.String(), { description: "Plain text of those messages." }),
});

const ChatTarget = Type.Object({ channel: Type.String(), target: Type.String(), sessionKey: Type.Optional(Type.String()) });

const HouseholdSummary = Type.Object({
  members: Type.Array(Type.Object({ id: Type.String(), name: Type.String(), role: Type.Union([Type.Literal("adult"), Type.Literal("teen")]), linked: Type.Boolean() })),
  accounts: Type.Array(Type.Object({ id: Type.String(), label: Type.String(), ownerId: Type.String(), shared: Type.Boolean() })),
  chat: Nullable(ChatTarget),
  today: IsoDate,
  timeZone: Type.String(),
  demoMode: Type.Boolean(),
  actingAs: Nullable(Type.String()),
  redactAmountsInGroup: Type.Boolean(),
  imports: Type.Integer(),
});

const SubView = Type.Object({
  id: Type.String(),
  name: Type.String(),
  accountId: Nullable(Type.String()),
  accountLabel: Type.String(),
  kind: Type.Enum(["recurring", "annual", "trial"]),
  cadence: Cadence,
  amountCents: Type.Integer(),
  monthlyCents: Type.Integer(),
  status: Status,
  ownerId: Nullable(Type.String()),
  ownerName: Nullable(Type.String()),
  flags: Type.Array(Type.String()),
  lastCharge: Nullable(IsoDate),
  nextExpected: Nullable(IsoDate),
  trialEnd: Nullable(IsoDate),
  cancelBy: Nullable(IsoDate),
  daysToCancelBy: Nullable(Type.Integer()),
  claimedBy: Nullable(Type.String()),
  proofOn: Nullable(IsoDate),
  verifiedOn: Nullable(IsoDate),
  avoided: Type.Boolean(),
  confidence: Type.String(),
  nameSource: Type.String(),
});

const Overview = Type.Object({
  today: IsoDate,
  household: HouseholdSummary,
  totals: Type.Object({
    foundCount: Type.Integer(),
    payingCount: Type.Integer(),
    monthlyCents: Type.Integer(),
    yearlyCents: Type.Integer(),
    leaksYearlyCents: Type.Integer(),
    clawedBackYearlyCents: Type.Integer(),
    needOwner: Type.Integer(),
    needDecision: Type.Integer(),
  }),
  leaks: Type.Array(Type.Object({ subId: Type.String(), name: Type.String(), reason: Type.String(), yearlyCents: Type.Integer() })),
  clawedBack: Type.Array(Type.Object({ subId: Type.String(), name: Type.String(), yearlyCents: Type.Integer(), avoided: Type.Boolean() })),
  subscriptions: Type.Array(SubView),
  truncated: Type.Boolean(),
});

const HistoryEntry = Type.Object({
  at: Type.String(),
  day: IsoDate,
  byMemberId: Nullable(Type.String()),
  action: Type.String(),
  note: Type.String(),
  via: Type.String(),
});

const Details = Type.Object({
  ...SubView.properties,
  ruleText: Type.String(),
  evidence: Type.Array(Type.Object({ date: IsoDate, descriptor: Type.String(), amountCents: Type.Integer(), file: Type.String(), line: Type.Integer() })),
  history: Type.Array(HistoryEntry),
});

const ImportResult = Type.Object({
  ok: Type.Boolean(),
  file: Type.String(),
  account: Type.String(),
  rowsRead: Type.Integer(),
  added: Type.Integer(),
  duplicates: Type.Integer(),
  rejected: Type.Integer(),
  rejectedRows: Type.Optional(
    Type.Array(Type.Object({ line: Type.Integer(), reason: Type.String(), raw: Type.Optional(Type.String({ maxLength: 300 })) }), {
      maxItems: 50,
      description: "Why rows were set aside. The statement text itself is only returned to the page.",
    }),
  ),
  newSubscriptions: Type.Integer(),
  needsDateOrder: Type.Optional(Type.String({ description: "Ask the family which date order the bank uses, then import again with dayFirst." })),
  error: Type.Optional(Type.String()),
  delivery: Delivery,
  note: Type.String({ description: "What to tell the family, in one short line." }),
});

const AsMember = Type.Optional(Type.Union([MemberId, Type.Null()], { description: "Page only: the member the dashboard is acting as." }));

const DecideAction = Type.Enum(["keep", "cancel", "claim", "done", "snooze", "resub", "stillon", "ended"], {
  description:
    "keep: they want it. cancel: someone will cancel it (claim is the same for trials). done: it was cancelled. snooze: remind tomorrow. resub: they re-subscribed on purpose. stillon: a 'maybe stopped' item is still wanted. ended: it stopped by itself.",
});

export const contract = defineFeatureContract({
  pluginId: "clawback",
  operations: {
    setup: {
      kind: "action",
      description:
        "Set up the household: its members (2 to 8 people), optionally its bank accounts, and bind this chat as the family chat where ClawBack posts. Run once, or again to change members.",
      input: Type.Object(
        {
          members: Type.Array(
            Type.Object({
              id: Type.Optional(MemberId),
              name: Words(40, "First name as the family uses it."),
              role: Type.Optional(Type.Union([Type.Literal("adult"), Type.Literal("teen")])),
            }),
            { minItems: 1, maxItems: 8 },
          ),
          accounts: Type.Optional(
            Type.Array(
              Type.Object({
                id: Type.Optional(MemberId),
                label: Words(60, "How the family calls the account, e.g. \"Maya's checking\"."),
                owner: Words(40, "The member who holds it (id or name)."),
                shared: Type.Optional(Type.Boolean({ description: "True when the whole family pays from it." })),
              }),
              { maxItems: 12 },
            ),
          ),
          bindThisChat: Type.Optional(Type.Boolean({ description: "Post ClawBack's messages to the chat this request came from. Default true." })),
          timeZone: Type.Optional(Type.String({ maxLength: 64 })),
          escalateTo: Type.Optional(Words(40, "Who to ping when nobody picks something up.")),
          redactAmountsInGroup: Type.Optional(Type.Boolean()),
          asMember: AsMember,
        },
        { additionalProperties: false },
      ),
      output: Type.Object({ household: HouseholdSummary, note: Type.String() }),
      tool: { name: "clawback_setup", label: "Set up the household" },
    },
    import_statement: {
      kind: "action",
      description:
        "Import a bank or card statement export (CSV or TSV) the family attached or named. Pass the file reference exactly as you received it; never type statement rows yourself. ClawBack posts the summary and its questions to the family chat itself, so reply with one short line only.",
      input: Type.Object(
        {
          file: Words(1024, "The attachment reference or file path, exactly as received."),
          accountId: Type.Optional(MemberId),
          account: Type.Optional(
            Type.Object({ label: Words(60, "A new account's name."), owner: Words(40, "Who holds it."), shared: Type.Optional(Type.Boolean()) }),
          ),
          dayFirst: Type.Optional(Type.Boolean({ description: "Only after the family said the bank writes day/month." })),
        },
        { additionalProperties: false },
      ),
      output: ImportResult,
      tool: { name: "clawback_import_statement", label: "Import a statement" },
    },
    upload_statement: {
      kind: "action",
      description: "Import a statement file dropped on the ClawBack page.",
      input: Type.Object(
        {
          fileName: Type.String({ minLength: 1, maxLength: 200 }),
          text: Type.String({ minLength: 1, maxLength: 750_000 }),
          accountId: Type.Optional(MemberId),
          account: Type.Optional(Type.Object({ label: Words(60, "A new account's name."), owner: Words(40, "Who holds it."), shared: Type.Optional(Type.Boolean()) })),
          dayFirst: Type.Optional(Type.Boolean()),
        },
        { additionalProperties: false },
      ),
      output: ImportResult,
    },
    log_trial: {
      kind: "action",
      description:
        "Log a free trial someone started, so ClawBack can alarm before it turns paid. Copy each value as the person wrote it ('today', 'Dec 19', '7 days', '$13.99/month'); ClawBack works out the dates. For a forwarded receipt, pass its full text as receiptText: each value must appear in it word for word.",
      input: Type.Object(
        {
          service: Words(80, "The service, as written."),
          start: Words(40, "When it started, as written."),
          length: Words(40, "How long the trial lasts, as written."),
          price: Type.Optional(Words(40, "The price after the trial, as written.")),
          member: Type.Optional(Words(40, "Whose trial it is. Default: the person who wrote.")),
          receiptText: Type.Optional(Type.String({ maxLength: 20_000 })),
        },
        { additionalProperties: false },
      ),
      output: Type.Object({ subId: Type.String(), cancelBy: Nullable(IsoDate), note: Type.String(), delivery: Delivery }),
      tool: { name: "clawback_log_trial", label: "Log a free trial" },
    },
    name_merchant: {
      kind: "action",
      description:
        "Give an unrecognised statement line a readable name. evidenceQuote must be copied from the statement line, and every word of the name must appear in it.",
      input: Type.Object(
        { subId: SubId, name: Words(60, "The readable name."), evidenceQuote: Words(120, "The part of the statement line the name comes from."), confirmedByFamily: Type.Optional(Type.Boolean()) },
        { additionalProperties: false },
      ),
      output: Type.Object({ note: Type.String() }),
      tool: { name: "clawback_name_merchant", label: "Name a statement line" },
    },
    overview: {
      kind: "query",
      description: "Totals and the list of subscriptions, optionally filtered by status, owner (a member id, or 'none') or open flag.",
      input: Type.Object(
        { status: Type.Optional(Status), owner: Type.Optional(Type.String({ maxLength: 24 })), flag: Type.Optional(FlagType), limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })) },
        { additionalProperties: false },
      ),
      output: Overview,
      tool: { name: "clawback_overview", label: "Subscription overview" },
    },
    details: {
      kind: "query",
      description: "Everything behind one subscription: the detection rule, every statement line it came from, and its history.",
      input: Type.Object({ subId: SubId }, { additionalProperties: false }),
      output: Details,
      tool: { name: "clawback_details", label: "Subscription details" },
    },
    decide: {
      kind: "action",
      description: "Record a family decision about one subscription. ClawBack posts the outcome to the chat.",
      input: Type.Object(
        {
          subId: SubId,
          action: DecideAction,
          member: Type.Optional(Words(40, "Who decided, when it isn't the person who wrote.")),
          assignee: Type.Optional(Words(40, "For cancel: who will do it.")),
          asMember: AsMember,
        },
        { additionalProperties: false },
      ),
      output: Type.Object({ note: Type.String(), status: Status, delivery: Delivery }),
      tool: { name: "clawback_decide", label: "Record a decision" },
    },
    set_owner: {
      kind: "action",
      description: "Say whose a subscription is: a member, or 'everyone' for the whole family.",
      input: Type.Object({ subId: SubId, owner: Words(40, "Member id or name, or 'everyone'."), asMember: AsMember }, { additionalProperties: false }),
      output: Type.Object({ note: Type.String(), delivery: Delivery }),
      tool: { name: "clawback_set_owner", label: "Set an owner" },
    },
    checkin: {
      kind: "action",
      description: "Post the weekly check-in to the family chat: totals, what needs a decision, upcoming cancel-by dates, and the clawed-back total.",
      input: Type.Object({}, { additionalProperties: false }),
      output: Type.Object({ delivery: Delivery, note: Type.String() }),
      tool: { name: "clawback_checkin", label: "Weekly check-in" },
    },
    due: {
      kind: "action",
      description: "Post today's trial alarms, reminders, escalations and verification results. Posts nothing when nothing is due.",
      input: Type.Object({}, { additionalProperties: false }),
      output: Type.Object({ count: Type.Integer(), delivery: Delivery, note: Type.String() }),
      tool: { name: "clawback_due", label: "Today's alarms" },
    },
    status: {
      kind: "query",
      description: "Whether ClawBack is set up, and the household summary.",
      input: Type.Object({}, { additionalProperties: false }),
      output: Type.Object({ ready: Type.Boolean(), household: Nullable(HouseholdSummary), demoAvailable: Type.Boolean() }),
    },
    demo: {
      kind: "action",
      description: "Demo controls for the fictional sample household: load it, move the demo clock, act as a member, import January, reset.",
      input: Type.Object(
        {
          action: Type.Enum(["setup", "load", "today", "next_day", "act_as", "january", "reset"]),
          day: Type.Optional(IsoDate),
          memberId: Type.Optional(Nullable(MemberId)),
        },
        { additionalProperties: false },
      ),
      output: Type.Object({ note: Type.String(), delivery: Delivery }),
    },
  },
  events: {
    changed: Type.Object({ reason: Type.String({ maxLength: 64 }) }),
  },
});

export type ClawbackContract = typeof contract;
export const TOOL_NAMES: string[] = Object.values(contract.operations).flatMap((op) => ("tool" in op && op.tool ? [op.tool.name as string] : []));
