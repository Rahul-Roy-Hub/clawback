import { describe, expect, it } from "vitest";
import { parseStatement, sniffDelimiter, tokenize } from "../src/engine/csv.js";
import { addMonths, parseDateWords, parseLengthWords, readStatementDate } from "../src/engine/dates.js";
import { classifyCadence, detectAll, monthlyEquivalent } from "../src/engine/detect.js";
import { callbackValue, checkinMessage, dueMessage, flagQuestion, followUpQuestions, importSummaryMessages, MAX_CALLBACK_BYTES, ownerQuestion, parseCallback } from "../src/engine/digest.js";
import {
  ClawbackError,
  createHousehold,
  decide,
  importStatement,
  logTrial,
  nameMerchant,
  runDue,
  setDemoToday,
  setOwner,
  setupHousehold,
  totals,
} from "../src/engine/ledger.js";
import { formatMoney, parseMoney, parseMoneyWords } from "../src/engine/money.js";
import { cleanDescriptor, identifyMerchant, validateProposedName } from "../src/engine/normalize.js";
import type { Account, Household, Transaction } from "../src/engine/types.js";

const NOW = new Date("2026-12-19T18:00:00Z");

describe("money", () => {
  it.each([
    ["12.99", 1299],
    ["-12.99", -1299],
    ["12.99-", -1299],
    ["(12.99)", -1299],
    ["$1,234.50", 123450],
    ["1.234,56", 123456],
    ["-12,99", -1299],
    ["0", 0],
    ["$ 7", 700],
    ["USD 15.00", 1500],
  ])("parses %s", (input, cents) => expect(parseMoney(input)).toBe(cents));

  it.each(["4O.17", "", "abc", "1,2345.00", "12.345", "1.2.3"])("rejects %s", (input) => expect(parseMoney(input)).toBeNull());

  it("formats", () => {
    expect(formatMoney(123456)).toBe("$1,234.56");
    expect(formatMoney(-5)).toBe("-$0.05");
    expect(parseMoneyWords("$13.99/month")).toBe(1399);
    expect(parseMoneyWords("13 a month")).toBe(1300);
  });
});

describe("dates", () => {
  it("reads statement dates", () => {
    expect(readStatementDate("2026-12-03")).toEqual({ kind: "iso", iso: "2026-12-03" });
    expect(readStatementDate("03 Dec 2026")).toEqual({ kind: "iso", iso: "2026-12-03" });
    expect(readStatementDate("Dec 3, 2026")).toEqual({ kind: "iso", iso: "2026-12-03" });
    expect(readStatementDate("12/03/2026")).toEqual({ kind: "numeric", a: 12, b: 3, y: 2026 });
    expect(readStatementDate("31/02/2026").kind).toBe("numeric");
    expect(readStatementDate("Total").kind).toBe("bad");
  });

  it("turns people's words into dates", () => {
    const today = "2026-12-19"; // a Saturday
    expect(parseDateWords("today", today)).toBe("2026-12-19");
    expect(parseDateWords("yesterday", today)).toBe("2026-12-18");
    expect(parseDateWords("Dec 20", today)).toBe("2026-12-20");
    expect(parseDateWords("20th December", today)).toBe("2026-12-20");
    expect(parseDateWords("December 19, 2026", today)).toBe("2026-12-19");
    expect(parseDateWords("Jan 3", today)).toBe("2027-01-03");
    expect(parseDateWords("Wednesday", today)).toBe("2026-12-16");
    expect(parseDateWords("last saturday", today)).toBe("2026-12-12");
    expect(parseDateWords("3 days ago", today)).toBe("2026-12-16");
    expect(parseDateWords("soonish", today)).toBeNull();
  });

  it("reads trial lengths", () => {
    expect(parseLengthWords("7 days")).toEqual({ days: 7 });
    expect(parseLengthWords("7-day")).toEqual({ days: 7 });
    expect(parseLengthWords("two weeks")).toEqual({ days: 14 });
    expect(parseLengthWords("a month")).toEqual({ months: 1 });
    expect(parseLengthWords("1 year")).toEqual({ months: 12 });
    expect(parseLengthWords("forever")).toBeNull();
  });

  it("adds months without drifting off the anchor day", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-02-28", 1, 31)).toBe("2026-03-31");
  });
});

describe("csv", () => {
  it("tokenizes quotes, escaped quotes and line breaks inside quotes", () => {
    const recs = tokenize('a,"b, c","say ""hi""","two\nlines"\nx,y,z,w\n', ",");
    expect(recs).toHaveLength(2);
    expect(recs[0]!.fields).toEqual(["a", "b, c", 'say "hi"', "two\nlines"]);
    expect(recs[1]!.line).toBe(3);
  });

  it("sniffs the delimiter", () => {
    expect(sniffDelimiter("a;b;c\n1;2;3\n4;5,5;6\n")).toBe(";");
    expect(sniffDelimiter("a\tb\tc\n1\t2\t3\n")).toBe("\t");
    expect(sniffDelimiter('"x, y"\na,b,c\n1,2,3\n')).toBe(",");
  });

  it("asks once when every date could be read either way", () => {
    const text = "Date,Description,Amount\n01/02/2026,NETFLIX,-15.49\n02/03/2026,NETFLIX,-15.49\n03/04/2026,NETFLIX,-15.49\n";
    const r = parseStatement(text, { fileName: "x.csv", accountId: "a" });
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.reason).toBe("needs_date_order");
    const r2 = parseStatement(text, { fileName: "x.csv", accountId: "a", dayFirst: true });
    expect(r2.ok && r2.transactions.map((t) => t.date)).toEqual(["2026-02-01", "2026-03-02", "2026-04-03"]);
  });

  it("refuses a file whose dates contradict each other", () => {
    const text = "Date,Description,Amount\n13/01/2026,A,-1\n01/13/2026,B,-1\n";
    const r = parseStatement(text, { fileName: "x.csv", accountId: "a" });
    expect(r.ok === false && r.reason).toBe("inconsistent_dates");
  });

  it("never drops a row silently", () => {
    const text = [
      "Bank export",
      "Date,Description,Amount",
      "2026-01-05,NETFLIX,-15.49",
      "2026-01-06,,-3.00",
      "not a date,X,-1.00",
      "2026-01-07,Y,abc",
      "2026-01-08,Z",
      "",
      "2026-01-09,PAYROLL,2000.00",
    ].join("\n");
    const r = parseStatement(text, { fileName: "x.csv", accountId: "a" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.transactions).toHaveLength(2);
    expect(r.rejected.map((x) => [x.line, x.reason])).toEqual([
      [1, "above the header row (statement preamble)"],
      [4, "no description"],
      [5, 'unreadable date "not a date"'],
      [6, 'unreadable amount "abc"'],
      [7, "expected 3 columns, found 2"],
    ]);
    expect(r.rowsRead).toBe(6);
  });

  it("gives identical rows on the same day different ids, and the same ids across exports", () => {
    const text = "Date,Description,Amount\n2026-01-05,COFFEE,-4.50\n2026-01-05,COFFEE,-4.50\n";
    const a = parseStatement(text, { fileName: "a.csv", accountId: "acct" });
    const b = parseStatement(text + "2026-01-06,TEA,-3.00\n", { fileName: "b.csv", accountId: "acct" });
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(new Set(a.transactions.map((t) => t.id)).size).toBe(2);
    expect(b.transactions.slice(0, 2).map((t) => t.id)).toEqual(a.transactions.map((t) => t.id));
  });

  it("works out that debits are positive in some exports", () => {
    const rows = ["Date,Description,Amount", ...Array.from({ length: 6 }, (_, i) => `2026-01-0${i + 1},SHOP ${i},${10 + i}.00`), "2026-01-09,PAYMENT THANK YOU,-500.00"];
    const r = parseStatement(rows.join("\n"), { fileName: "x.csv", accountId: "a" });
    expect(r.ok && r.profile.debitSign).toBe("positive");
    expect(r.ok && r.transactions.find((t) => t.descriptorRaw.startsWith("PAYMENT"))!.amountCents).toBe(-50000);
  });
});

describe("merchant names", () => {
  it("strips processor prefixes only before a separator", () => {
    expect(cleanDescriptor("SP * BLUE BOTTLE")).toBe("BLUE BOTTLE");
    expect(cleanDescriptor("SPOTIFY USA")).toBe("SPOTIFY USA");
    expect(cleanDescriptor("SQ *SUNRISE BAKERY 4412")).toBe("SUNRISE BAKERY");
    expect(cleanDescriptor("AUDIBLE*2X4KQ81 AMZN.COM/BILL NJ")).toBe("AUDIBLE NJ");
    expect(cleanDescriptor("IRONWORKS FITNESS #0042")).toBe("IRONWORKS FITNESS");
  });

  it("knows common services and refuses processors", () => {
    expect(identifyMerchant("GOOGLE *YouTubePremium g.co/helppay#").key).toBe("youtube-premium");
    expect(identifyMerchant("YOUTUBE TV").key).toBe("youtube-tv");
    expect(identifyMerchant("PAYPAL *8473629")).toMatchObject({ key: "unknown-via-paypal", processorOnly: true });
    expect(identifyMerchant("IRONWORKS FITNESS #0042")).toMatchObject({ key: "ironworks-fitness", displayName: "Ironworks Fitness" });
  });

  it("accepts an AI-proposed name only with evidence from the statement line", () => {
    const line = "IRONWORKS FITNESS #0042 PORTLAND OR";
    expect(validateProposedName(line, "Ironworks Fitness", "IRONWORKS FITNESS").ok).toBe(true);
    expect(validateProposedName(line, "Ironworks Gym", "IRONWORKS FITNESS").ok).toBe(false);
    expect(validateProposedName(line, "Ironworks", "IRONWORKS GYM").ok).toBe(false);
    expect(validateProposedName("PAYPAL *IRONWORKS", "PayPal", "PAYPAL").ok).toBe(false);
    expect(validateProposedName(line, "ironworks.com", "IRONWORKS").ok).toBe(false);
  });
});

// ---------------------------------------------------------------- detection rules

let seq = 0;
function tx(date: string, desc: string, cents: number, accountId = "a"): Transaction {
  seq++;
  return { id: `t${seq}`, accountId, date, descriptorRaw: desc, amountCents: cents, currency: "USD", sourceFile: "f.csv", sourceLine: seq };
}
const acct = (id: string, ownerId: string): Account => ({ id, label: id, ownerId, shared: false });
const series = (dates: string[], desc: string, cents: number, accountId = "a") => dates.map((d) => tx(d, desc, cents, accountId));
const detect = (txs: Transaction[], end = "2026-12-18", accounts = [acct("a", "m1"), acct("b", "m2")]) =>
  detectAll({ transactions: txs, accounts, coverageEnd: { a: end, b: end } });

describe("detection", () => {
  it("needs enough charges per cadence", () => {
    expect(detect(series(["2026-10-05", "2026-11-05"], "NETFLIX", 1549))).toHaveLength(0);
    expect(detect(series(["2026-10-05", "2026-11-05", "2026-12-05"], "NETFLIX", 1549))[0]!.cadence).toBe("monthly");
    const weekly = Array.from({ length: 6 }, (_, i) => `2026-11-${String(2 + i * 7).padStart(2, "0")}`);
    expect(detect(series(weekly.slice(0, 5), "BREAD CLUB", 1200))).toHaveLength(0);
    expect(detect(series(weekly, "BREAD CLUB", 1200))[0]!.cadence).toBe("weekly");
  });

  it("tells 4-weekly from monthly", () => {
    const four = ["2026-06-01", "2026-06-29", "2026-07-27", "2026-08-24", "2026-09-21", "2026-10-19", "2026-11-16", "2026-12-14"];
    expect(classifyCadence(series(four, "GYM", 3900))!.cadence).toBe("4-weekly");
    const month = ["2026-07-05", "2026-08-05", "2026-09-05", "2026-10-05", "2026-11-05", "2026-12-05"];
    expect(classifyCadence(series(month, "GYM", 3900))!.cadence).toBe("monthly");
  });

  it("finds annual renewals only when the amount holds", () => {
    expect(detect(series(["2025-01-14", "2026-01-14"], "AUDIBLE", 14950))[0]!.cadence).toBe("annual");
    expect(detect([tx("2025-01-14", "AUDIBLE", 14950), tx("2026-01-14", "AUDIBLE", 16950)])).toHaveLength(0);
  });

  it("ignores spending with amounts that wander", () => {
    const groceries = Array.from({ length: 20 }, (_, i) => tx(`2026-${String(7 + Math.floor(i / 4)).padStart(2, "0")}-${String(3 + (i % 4) * 7).padStart(2, "0")}`, "KROGER #0614", 4000 + i * 137));
    expect(detect(groceries)).toHaveLength(0);
  });

  it("ignores transfers and pay even when they repeat", () => {
    expect(detect(series(["2026-09-02", "2026-10-02", "2026-11-02", "2026-12-02"], "ONLINE TRANSFER TO SAV", 30000))).toHaveLength(0);
  });

  it("flags a price rise of at least 5% and 50 cents", () => {
    const up = [...series(["2026-07-12", "2026-08-12", "2026-09-12"], "SPOTIFY", 1199), ...series(["2026-10-12", "2026-11-12"], "SPOTIFY", 1299)];
    expect(detect(up)[0]!.flags).toContainEqual({ type: "price_up", fromCents: 1199, toCents: 1299, on: "2026-10-12" });
    const tiny = [...series(["2026-07-12", "2026-08-12", "2026-09-12"], "SPOTIFY", 1199), ...series(["2026-10-12", "2026-11-12"], "SPOTIFY", 1229)];
    expect(detect(tiny)[0]!.flags.filter((f) => f.type === "price_up")).toEqual([]);
  });

  it("flags a double charge without breaking the series", () => {
    const xs = [...series(["2026-09-09", "2026-10-09", "2026-11-09", "2026-12-09"], "XBOX", 1999), tx("2026-11-10", "XBOX", 1999)];
    const s = detect(xs)[0]!;
    expect(s.confidence).toBe("high");
    expect(s.flags.map((f) => f.type)).toContain("double_charge");
  });

  it("flags a trial that turned paid", () => {
    const xs = [tx("2026-08-14", "METRO HERALD DIGITAL", 100), ...series(["2026-09-14", "2026-10-14", "2026-11-14"], "METRO HERALD DIGITAL", 1799)];
    const s = detect(xs)[0]!;
    expect(s.flags[0]).toMatchObject({ type: "trial_turned_paid", trialCents: 100, paidCents: 1799 });
    expect(s.amountCents).toBe(1799);
  });

  it("flags a service that came back after stopping, and one that may have stopped", () => {
    const months = ["2026-01-03", "2026-02-03", "2026-03-03", "2026-04-03", "2026-05-03", "2026-06-03", "2026-07-03", "2026-08-03"];
    const back = detect(series([...months, "2026-12-03"], "HULU", 1799))[0]!;
    expect(back.flags).toContainEqual({ type: "came_back", stoppedAfter: "2026-08-03", restartedOn: "2026-12-03", missedCycles: 3 });
    const stopped = detect(series(months, "HULU", 1799))[0]!;
    expect(stopped.flags).toContainEqual({ type: "maybe_stopped", lastCharge: "2026-08-03", since: "2026-08-03" });
  });

  it("flags duplicates across members and two plans on one account", () => {
    const m = ["2026-09-01", "2026-10-01", "2026-11-01", "2026-12-01"];
    const two = detect([...series(m, "YOUTUBE PREMIUM", 1399, "a"), ...series(m, "YOUTUBE PREMIUM", 1399, "b")]);
    expect(two.every((s) => s.duplicateOf.length === 1 && s.duplicateOf[0]!.reason === "two-members")).toBe(true);
    const plans = detect([...series(m, "SPOTIFY", 1199), ...series(["2026-09-17", "2026-10-17", "2026-11-17", "2026-12-17"], "SPOTIFY", 1699)]);
    expect(plans).toHaveLength(2);
    expect(plans.every((s) => s.duplicateOf[0]?.reason === "two-plans")).toBe(true);
  });

  it("works out the monthly equivalent", () => {
    expect(monthlyEquivalent(4796, "weekly")).toBe(20783);
    expect(monthlyEquivalent(3900, "4-weekly")).toBe(4225);
    expect(monthlyEquivalent(14950, "annual")).toBe(1246);
  });
});

// ---------------------------------------------------------------- ledger and messages

function family() {
  let h = createHousehold({ settings: { demoMode: true, demoToday: "2026-12-19" } });
  h = setupHousehold(h, {
    members: [
      { id: "maya", name: "Maya", role: "adult" },
      { id: "sam", name: "Sam", role: "adult" },
      { id: "leo", name: "Leo", role: "teen" },
    ],
    accounts: [{ id: "chk", label: "Maya's checking", ownerId: "maya", shared: true }],
  });
  const rows = ["Date,Description,Amount"];
  for (const d of ["07/05/2026", "08/05/2026", "09/05/2026", "10/05/2026", "11/05/2026", "12/05/2026"]) rows.push(`${d},NETFLIX.COM,-15.49`, `${d.replace("/05/", "/12/")},Spotify USA,-11.99`);
  rows.push("12/18/2026,KROGER #0614,-63.42");
  return importStatement(h, { text: rows.join("\n"), fileName: "chk.csv", accountId: "chk", now: NOW }).household;
}
const maya = { memberId: "maya", via: "chat" as const };

describe("ledger", () => {
  it("asks whose a personal service on a shared account is, and assumes Everyone for family plans", () => {
    const h = family();
    expect(h.subscriptions.find((s) => s.merchantKey === "netflix")!.ownerId).toBe("everyone");
    expect(h.subscriptions.find((s) => s.merchantKey === "spotify")!.ownerId).toBeNull();
  });

  it("only marks a cancellation verified when a statement covers the expected date", () => {
    let h = family();
    const id = h.subscriptions.find((s) => s.merchantKey === "spotify")!.id;
    h = decide(h, { subId: id, action: "claim", actor: maya, now: NOW }).household;
    h = decide(h, { subId: id, action: "done", actor: maya, now: NOW }).household;
    const s = h.subscriptions.find((x) => x.id === id)!;
    expect(s.watch).toEqual({ since: "2026-12-19", expectedOn: "2027-01-12", accountIds: ["chk"] });
    h = setDemoToday(h, "2027-01-20", NOW).household;
    expect(h.subscriptions.find((x) => x.id === id)!.status).toBe("cancelled_unverified"); // no statement yet
    const jan = "Date,Description,Amount\n01/05/2027,NETFLIX.COM,-15.49\n01/16/2027,KROGER #0614,-40.12\n";
    h = importStatement(h, { text: jan, fileName: "jan.csv", accountId: "chk", now: NOW }).household;
    expect(h.subscriptions.find((x) => x.id === id)!.status).toBe("cancelled_verified");
    expect(totals(h).clawedBackYearlyCents).toBe(1199 * 12);
  });

  it("asks if a quiet subscription was cancelled, but not once someone has said it was", () => {
    const quiet = "Date,Description,Amount\n01/05/2027,NETFLIX.COM,-15.49\n02/05/2027,NETFLIX.COM,-15.49\n02/20/2027,KROGER #0614,-40.12\n";
    const readQuiet = (h: Household) => {
      const r = importStatement(setDemoToday(h, "2027-02-20", NOW).household, { text: quiet, fileName: "feb.csv", accountId: "chk", now: NOW });
      const s = r.household.subscriptions.find((x) => x.merchantKey === "spotify")!;
      expect(s.flags.map((f) => f.type)).toContain("maybe_stopped");
      return { status: s.status, summary: importSummaryMessages(r.household, r.summary)[0]!.text, questions: followUpQuestions(r.household, r.summary).map((m) => m.text).join("\n") };
    };
    const id = family().subscriptions.find((s) => s.merchantKey === "spotify")!.id;
    const owned = setOwner(family(), { subId: id, ownerId: "maya", actor: maya, now: NOW }).household;

    const untouched = readQuiet(owned);
    expect(untouched.status).toBe("maybe_stopped");
    expect(untouched.summary).toContain("1 need a decision");
    expect(untouched.questions).toContain("No Spotify charge since Dec 12. Did someone cancel it");

    const cancelled = readQuiet(decide(owned, { subId: id, action: "done", actor: maya, now: NOW }).household);
    expect(cancelled.status).toBe("cancelled_verified");
    expect(cancelled.summary).not.toContain("need a decision");
    expect(cancelled.questions).toBe("");
  });

  it("refuses impossible transitions", () => {
    let h = family();
    const id = h.subscriptions.find((s) => s.merchantKey === "spotify")!.id;
    h = decide(h, { subId: id, action: "done", actor: maya, now: NOW }).household;
    expect(() => decide(h, { subId: id, action: "done", actor: maya, now: NOW })).toThrow(ClawbackError);
    expect(() => decide(h, { subId: "zzzzz", action: "keep", actor: maya, now: NOW })).toThrow(/No subscription/u);
  });

  it("logs a trial from the person's own words and alarms before it turns paid", () => {
    let h = family();
    const r = logTrial(h, { service: "disney plus", start: "today", length: "7 days", price: "$13.99 a month", memberId: "sam", actor: maya, now: NOW });
    expect(r.sub).toMatchObject({ displayName: "Disney+", trialEnd: "2026-12-26", cancelBy: "2026-12-25", amountCents: 1399 });
    h = r.household;
    h = setDemoToday(h, "2026-12-22", NOW).household;
    let due = runDue(h, NOW);
    expect(due.due).toEqual([{ kind: "trial_alarm", subId: r.sub.id, daysLeft: 3, snoozed: false }]);
    h = due.household;
    h = decide(h, { subId: r.sub.id, action: "snooze", actor: maya, now: NOW }).household;
    // "Remind me tomorrow" is a reply, so the snoozed reminder comes back without an escalation...
    h = setDemoToday(h, "2026-12-23", NOW).household;
    due = runDue(h, NOW);
    expect(due.due).toEqual([{ kind: "trial_alarm", subId: r.sub.id, daysLeft: 2, snoozed: true }]);
    // ...but a day of silence after that pings the escalation contact (Maya, the first adult).
    h = setDemoToday(due.household, "2026-12-24", NOW).household;
    due = runDue(h, NOW);
    expect(due.due).toEqual([
      { kind: "trial_alarm", subId: r.sub.id, daysLeft: 1, snoozed: false },
      { kind: "escalation", subId: r.sub.id, toMemberId: "maya" },
    ]);
    expect(runDue(due.household, NOW).due).toEqual([]);
    expect(() => logTrial(h, { service: "Hulu", start: "next year", length: "7 days", memberId: "sam", actor: maya })).toThrow(/can't read/u);
    expect(() =>
      logTrial(h, { service: "Hulu", start: "today", length: "7 days", memberId: "sam", sourceText: "Your Peacock trial", actor: maya }),
    ).toThrow(/word for word/u);
  });

  it("checks names the AI proposes against the statement line", () => {
    let h = family();
    h = importStatement(h, {
      text: "Date,Description,Amount\n09/14/2026,MTRHRLD DIGITAL SUB 4411,-17.99\n10/14/2026,MTRHRLD DIGITAL SUB 4411,-17.99\n11/14/2026,MTRHRLD DIGITAL SUB 4411,-17.99\n12/18/2026,KROGER,-1.00\n",
      fileName: "x.csv",
      accountId: "chk",
      now: NOW,
    }).household;
    const sub = h.subscriptions.find((s) => s.merchantKey.startsWith("mtrhrld"))!;
    expect(() => nameMerchant(h, { subId: sub.id, name: "Metro Herald", evidenceQuote: "MTRHRLD", source: "ai-checked", actor: maya })).toThrow(/aren't in the quote/u);
    const ok = nameMerchant(h, { subId: sub.id, name: "Mtrhrld Digital", evidenceQuote: "MTRHRLD DIGITAL", source: "ai-checked", actor: maya });
    expect(ok.sub.displayName).toBe("Mtrhrld Digital");
  });
});

describe("messages", () => {
  it("keeps every callback value within Telegram's limit and parses it back", () => {
    const v = callbackValue("own", "k3f9a", "2");
    expect(new TextEncoder().encode(v).length).toBeLessThanOrEqual(MAX_CALLBACK_BYTES);
    expect(parseCallback(v)).toEqual({ verb: "own", subId: "k3f9a", arg: "2" });
    expect(parseCallback("callback_data: cb:done:k3f9a")).toEqual({ verb: "done", subId: "k3f9a" });
    expect(parseCallback("cb:rm:k3f9a")).toBeNull();
  });

  it("builds questions, alarms and the check-in from code", () => {
    const h = family();
    const spotify = h.subscriptions.find((s) => s.merchantKey === "spotify")!;
    const q = ownerQuestion(h, spotify);
    expect(q.text).toContain("Whose is Spotify? $11.99/mo on Maya's checking since Jul 12.");
    expect(q.presentation.blocks.at(-1)).toMatchObject({ type: "buttons" });
    expect(flagQuestion(h, spotify)).toBeNull();
    const c = checkinMessage(h, "2026-12-20");
    expect(c.text).toContain("2 subscriptions · $27.48/mo · $330/yr");
    const all = JSON.stringify(c.presentation);
    for (const m of all.matchAll(/"value":"([^"]+)"/gu)) expect(m[1]!.length).toBeLessThanOrEqual(MAX_CALLBACK_BYTES);
  });

  it("hides amounts from the group when asked", () => {
    let h = family();
    h = { ...h, settings: { ...h.settings, redactAmountsInGroup: true } };
    const c = checkinMessage(h, "2026-12-20");
    expect(c.text).not.toMatch(/\$\d/u);
    const r = logTrial(h, { service: "Disney+", start: "today", length: "7 days", price: "$13.99", memberId: "sam", actor: maya, now: NOW });
    const alarm = dueMessage(r.household, { kind: "trial_alarm", subId: r.sub.id, daysLeft: 1, snoozed: false })!;
    expect(alarm.text).not.toMatch(/\$\d/u);
  });
});
