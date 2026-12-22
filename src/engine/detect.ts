import { cadenceDays, dayOfMonth, diffDays, formatShortDate, nextExpectedDate } from "./dates.js";
import { formatMoney } from "./money.js";
import { identifyMerchant, type MerchantInfo } from "./normalize.js";
import type { Account, Cadence, Cents, Confidence, Flag, IsoDate, SubKind, Transaction } from "./types.js";

// Finds subscriptions in transactions. Every threshold is a named constant, and every
// finding carries the statement lines it came from and the rule that fired, in words.

export const RULES = {
  weekly: { minGap: 6, maxGap: 8, minCharges: 6 },
  fourWeekly: { minGap: 26, maxGap: 30, minMedian: 27, maxMedian: 29, minCharges: 5 },
  monthly: { minGap: 25, maxGap: 35, minCharges: 3 },
  annual: { minGap: 350, maxGap: 380, minCharges: 2, amountTolerance: 0.01 },
  highConfidence: { minCharges: 4, maxDeviationDays: 5 },
  /** Amounts within 1% count as the same price. */
  sameAmountTolerance: 0.01,
  /** A series must hold at least this share of a merchant's charges on that account. */
  minShareOfMerchant: 0.5,
  doubleCharge: { withinDays: 3 },
  trial: { maxCents: 199, minPaidCents: 300, minDaysToPaid: 5, maxDaysToPaid: 31 },
  priceUp: { minRatio: 0.05, minCents: 50 },
  /** A gap this many times the usual one splits a series ("came back?"). */
  comeBackGapFactor: 2.5,
  comeBackMinMissedCycles: 2,
  comeBackMaxTailCharges: 2,
  /** No charge for this many cycles since the last one: "maybe stopped?". */
  maybeStoppedCycles: 1.5,
  possibleTrialWindowDays: 31,
} as const;

/** Money moving between people or accounts, pay, fees and loans: recurring, but never a subscription. */
export const NOT_A_SUBSCRIPTION =
  /\b(TRANSFER|XFER|ATM|ZELLE|VENMO|CASH APP|CHECK|CHEQUE|DEPOSIT|PAYROLL|SALARY|INTEREST|FEE|AUTOPAY|PAYMENT|MORTGAGE|RENT|LOAN|TAX|IRS)\b/u;

export interface DetectedSeries {
  seriesKey: string;
  accountId: string;
  merchant: MerchantInfo;
  kind: SubKind;
  cadence: Cadence;
  amountCents: Cents;
  monthlyEquivalentCents: Cents;
  firstCharge: IsoDate;
  lastCharge: IsoDate;
  nextExpected: IsoDate;
  anchorDay: number;
  confidence: Confidence;
  ruleText: string;
  /** Flags except duplicates, which `detectAll` adds by series key. */
  flags: Flag[];
  duplicateOf: { seriesKey: string; reason: "two-members" | "two-plans" }[];
  evidenceTxIds: string[];
}

export function monthlyEquivalent(amountCents: Cents, cadence: Cadence): Cents {
  switch (cadence) {
    case "weekly":
      return Math.round((amountCents * 52) / 12);
    case "4-weekly":
      return Math.round((amountCents * 13) / 12);
    case "monthly":
      return amountCents;
    case "annual":
      return Math.round(amountCents / 12);
  }
}

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};

export const sameAmount = (a: Cents, b: Cents): boolean =>
  Math.abs(a - b) <= Math.max(1, Math.round(Math.max(a, b) * RULES.sameAmountTolerance));

interface Run {
  amount: Cents;
  txs: Transaction[];
}

function amountRuns(charges: Transaction[]): Run[] {
  const runs: Run[] = [];
  for (const t of charges) {
    const last = runs[runs.length - 1];
    if (last && sameAmount(last.amount, t.amountCents)) {
      last.txs.push(t);
      last.amount = t.amountCents;
    } else runs.push({ amount: t.amountCents, txs: [t] });
  }
  return runs;
}

/** Steady prices: every price but the latest was charged at least twice, and at most 3 prices. */
function isSteady(runs: Run[]): boolean {
  if (runs.length === 0 || runs.length > 3) return false;
  return runs.slice(0, -1).every((r) => r.txs.length >= 2);
}

interface CadenceFit {
  cadence: Cadence;
  confidence: Confidence;
  medianGap: number;
  maxDeviation: number;
}

export function classifyCadence(charges: Transaction[]): CadenceFit | null {
  const n = charges.length;
  if (n < 2) return null;
  const gaps = charges.slice(1).map((t, i) => diffDays(charges[i]!.date, t.date));
  const med = median(gaps);
  const maxDeviation = Math.max(...gaps.map((g) => Math.abs(g - med)));
  const confidence: Confidence =
    n >= RULES.highConfidence.minCharges && maxDeviation <= RULES.highConfidence.maxDeviationDays ? "high" : "medium";
  const fit = (cadence: Cadence): CadenceFit => ({ cadence, confidence, medianGap: med, maxDeviation });

  const w = RULES.weekly;
  if (med >= w.minGap && med <= w.maxGap && n >= w.minCharges) return fit("weekly");

  const f = RULES.fourWeekly;
  const doms = new Set(charges.map((t) => dayOfMonth(t.date)));
  if (
    n >= f.minCharges &&
    med >= f.minMedian &&
    med <= f.maxMedian &&
    gaps.every((g) => g >= f.minGap && g <= f.maxGap) &&
    doms.size > n / 2
  ) {
    return fit("4-weekly");
  }

  const m = RULES.monthly;
  if (med >= m.minGap && med <= m.maxGap && n >= m.minCharges) return fit("monthly");

  const a = RULES.annual;
  if (med >= a.minGap && med <= a.maxGap && n >= a.minCharges) {
    const first = charges[0]!.amountCents;
    if (charges.every((t) => Math.abs(t.amountCents - first) <= Math.max(1, first * a.amountTolerance))) {
      return fit("annual");
    }
  }
  return null;
}

interface SeriesFit {
  charges: Transaction[];
  main: Transaction[];
  fit: CadenceFit;
  comeBack: { stoppedAfter: IsoDate; restartedOn: IsoDate; missedCycles: number } | null;
}

/** Fit one cadence to charges, allowing one long break followed by a short restart ("came back?"). */
function fitSeries(charges: Transaction[]): SeriesFit | null {
  if (!isSteady(amountRuns(charges))) return null;
  if (charges.length >= 4) {
    const gaps = charges.slice(1).map((t, i) => diffDays(charges[i]!.date, t.date));
    const usual = median(gaps);
    // The last long break, if the part after it is short, is a recent restart.
    for (let i = gaps.length - 1; i >= 0; i--) {
      if (gaps[i]! <= usual * RULES.comeBackGapFactor) continue;
      const before = charges.slice(0, i + 1);
      const after = charges.slice(i + 1);
      if (after.length > RULES.comeBackMaxTailCharges) break;
      const fit = classifyCadence(before);
      if (!fit) break;
      const missed = Math.round(gaps[i]! / cadenceDays(fit.cadence)) - 1;
      if (missed < RULES.comeBackMinMissedCycles) break;
      return {
        charges,
        main: before,
        fit,
        comeBack: { stoppedAfter: before[before.length - 1]!.date, restartedOn: after[0]!.date, missedCycles: missed },
      };
    }
  }
  const whole = classifyCadence(charges);
  return whole ? { charges, main: charges, fit: whole, comeBack: null } : null;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function describeRule(s: SeriesFit, extra: string[]): string {
  const n = s.main.length;
  const { cadence, medianGap, maxDeviation, confidence } = s.fit;
  const gap = Math.round(medianGap);
  const dev = Math.max(1, Math.round(maxDeviation));
  const spread = maxDeviation === 0 ? "exactly that every time" : `all within ±${dev} ${dev === 1 ? "day" : "days"}`;
  const what =
    cadence === "annual"
      ? `${plural(n, "charge")} about a year apart (${gap} days), same amount`
      : `${plural(n, "charge")} about ${gap} days apart (${cadence}), ${spread}`;
  return [`${what}; ${confidence} confidence.`, ...extra].join(" ");
}

export interface DetectInput {
  transactions: Transaction[];
  accounts: Account[];
  /** Latest date each account's statements cover. */
  coverageEnd: Record<string, IsoDate>;
  /** Names the family or agent confirmed, keyed by merchant key. */
  merchantNames?: Record<string, { name: string }>;
}

export function detectAll(input: DetectInput): DetectedSeries[] {
  const groups = new Map<string, { accountId: string; merchant: MerchantInfo; txs: Transaction[] }>();
  for (const t of input.transactions) {
    if (t.amountCents < 0) continue; // credits: payments, refunds, pay
    const merchant = identifyMerchant(t.descriptorRaw);
    if (!merchant.fromDictionary && NOT_A_SUBSCRIPTION.test(t.descriptorRaw.toUpperCase())) continue;
    const named = input.merchantNames?.[merchant.key];
    if (named) merchant.displayName = named.name;
    const key = `${t.accountId}|${merchant.key}`;
    const g = groups.get(key) ?? { accountId: t.accountId, merchant, txs: [] };
    g.txs.push(t);
    groups.set(key, g);
  }

  const out: DetectedSeries[] = [];
  for (const [groupKey, g] of groups) {
    const txs = [...g.txs].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const coverageEnd = input.coverageEnd[g.accountId] ?? txs[txs.length - 1]!.date;

    // 1. Double charges: same amount again within 3 days. Flagged, not part of the series.
    const charges: Transaction[] = [];
    const doubles: { first: Transaction; second: Transaction }[] = [];
    for (const t of txs) {
      const prev = charges[charges.length - 1];
      if (prev && t.amountCents > 0 && sameAmount(prev.amountCents, t.amountCents) && diffDays(prev.date, t.date) <= RULES.doubleCharge.withinDays) {
        doubles.push({ first: prev, second: t });
      } else charges.push(t);
    }

    // 2. Trial turned paid: a $0–$1.99 charge, then full price 5–31 days later.
    let trial: { tx: Transaction; paid: Transaction } | null = null;
    const first = charges[0];
    const second = charges[1];
    if (
      first &&
      second &&
      first.amountCents <= RULES.trial.maxCents &&
      second.amountCents >= RULES.trial.minPaidCents &&
      diffDays(first.date, second.date) >= RULES.trial.minDaysToPaid &&
      diffDays(first.date, second.date) <= RULES.trial.maxDaysToPaid
    ) {
      trial = { tx: first, paid: second };
      charges.shift();
    }

    // 3. Fit a cadence to the whole group, or else to each price on its own (two plans).
    const fits: { fit: SeriesFit; cluster: Cents | null }[] = [];
    const whole = fitSeries(charges);
    if (whole) fits.push({ fit: whole, cluster: null });
    else {
      const clusters: Transaction[][] = [];
      for (const t of charges) {
        const c = clusters.find((cl) => sameAmount(cl[0]!.amountCents, t.amountCents));
        if (c) c.push(t);
        else clusters.push([t]);
      }
      for (const cl of clusters) {
        if (cl.length < 2) continue;
        const f = fitSeries(cl);
        if (f) fits.push({ fit: f, cluster: cl[0]!.amountCents });
      }
    }
    const eligible = fits.filter((f) => f.fit.charges.length >= charges.length * RULES.minShareOfMerchant);

    if (eligible.length === 0) {
      const series = trialOnlySeries(g.accountId, groupKey, g.merchant, trial, charges, coverageEnd);
      if (series) out.push(series);
      continue;
    }

    for (const { fit, cluster } of eligible) {
      const flags: Flag[] = [];
      const extra: string[] = [];
      const seriesCharges = fit.charges;
      const last = seriesCharges[seriesCharges.length - 1]!;
      const runs = amountRuns(seriesCharges);
      if (runs.length >= 2) {
        const prev = runs[runs.length - 2]!;
        const cur = runs[runs.length - 1]!;
        if (cur.amount - prev.amount >= RULES.priceUp.minCents && cur.amount >= prev.amount * (1 + RULES.priceUp.minRatio)) {
          flags.push({ type: "price_up", fromCents: prev.amount, toCents: cur.amount, on: cur.txs[0]!.date });
          extra.push(`Price went from ${formatMoney(prev.amount)} to ${formatMoney(cur.amount)} on ${formatShortDate(cur.txs[0]!.date)}.`);
        }
      }
      if (trial && cluster === null) {
        flags.push({
          type: "trial_turned_paid",
          trialOn: trial.tx.date,
          trialCents: trial.tx.amountCents,
          paidOn: trial.paid.date,
          paidCents: trial.paid.amountCents,
        });
        extra.push(`Started with a ${formatMoney(trial.tx.amountCents)} trial charge on ${formatShortDate(trial.tx.date)}.`);
      }
      if (fit.comeBack) {
        flags.push({ type: "came_back", ...fit.comeBack });
        extra.push(
          `No charge for ${plural(fit.comeBack.missedCycles, "cycle")} after ${formatShortDate(fit.comeBack.stoppedAfter)}, then charged again on ${formatShortDate(fit.comeBack.restartedOn)}.`,
        );
      }
      const seriesDoubles = doubles.filter((d) => seriesCharges.includes(d.first));
      for (const d of seriesDoubles) {
        flags.push({ type: "double_charge", on: d.second.date, txIds: [d.first.id, d.second.id] });
        extra.push(`Charged twice: ${formatShortDate(d.first.date)} and ${formatShortDate(d.second.date)}.`);
      }
      const cadence = fit.fit.cadence;
      const sinceLast = diffDays(last.date, coverageEnd);
      if (sinceLast > cadenceDays(cadence) * RULES.maybeStoppedCycles) {
        flags.push({ type: "maybe_stopped", lastCharge: last.date, since: last.date });
        extra.push(`No charge since ${formatShortDate(last.date)} (statements run to ${formatShortDate(coverageEnd)}).`);
      }
      const domCounts = new Map<number, number>();
      for (const t of fit.main) domCounts.set(dayOfMonth(t.date), (domCounts.get(dayOfMonth(t.date)) ?? 0) + 1);
      const anchorDay = [...domCounts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]![0];
      const evidence = [
        ...(trial && cluster === null ? [trial.tx] : []),
        ...seriesCharges,
        ...seriesDoubles.map((d) => d.second),
      ].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
      out.push({
        seriesKey: cluster === null ? groupKey : `${groupKey}|${cluster}`,
        accountId: g.accountId,
        merchant: g.merchant,
        kind: cadence === "annual" ? "annual" : "recurring",
        cadence,
        amountCents: last.amountCents,
        monthlyEquivalentCents: monthlyEquivalent(last.amountCents, cadence),
        firstCharge: evidence[0]!.date,
        lastCharge: last.date,
        nextExpected: nextExpectedDate(last.date, cadence, cadence === "monthly" || cadence === "annual" ? anchorDay : undefined),
        anchorDay,
        confidence: fit.fit.confidence,
        ruleText: describeRule(fit, extra),
        flags,
        duplicateOf: [],
        evidenceTxIds: evidence.map((t) => t.id),
      });
    }
  }

  markDuplicates(out, input.accounts);
  out.sort((a, b) => b.monthlyEquivalentCents - a.monthlyEquivalentCents || a.seriesKey.localeCompare(b.seriesKey));
  return out;
}

/** Trials that don't (yet) make a full series: a trial that turned paid once, or one charge from a trial-prone service. */
function trialOnlySeries(
  accountId: string,
  groupKey: string,
  merchant: MerchantInfo,
  trial: { tx: Transaction; paid: Transaction } | null,
  charges: Transaction[],
  coverageEnd: IsoDate,
): DetectedSeries | null {
  if (trial) {
    const paid = charges.filter((t) => sameAmount(t.amountCents, trial.paid.amountCents));
    const last = paid[paid.length - 1]!;
    const gap = diffDays(trial.tx.date, trial.paid.date);
    const cadence: Cadence = gap <= 10 ? "weekly" : "monthly";
    return {
      seriesKey: groupKey,
      accountId,
      merchant,
      kind: "recurring",
      cadence,
      amountCents: last.amountCents,
      monthlyEquivalentCents: monthlyEquivalent(last.amountCents, cadence),
      firstCharge: trial.tx.date,
      lastCharge: last.date,
      nextExpected: nextExpectedDate(last.date, cadence),
      anchorDay: dayOfMonth(last.date),
      confidence: "low",
      ruleText: `A ${formatMoney(trial.tx.amountCents)} charge on ${formatShortDate(trial.tx.date)}, then ${formatMoney(trial.paid.amountCents)} ${gap} days later: looks like a trial that turned paid. Too few charges to be sure of the cadence; low confidence.`,
      flags: [
        { type: "trial_turned_paid", trialOn: trial.tx.date, trialCents: trial.tx.amountCents, paidOn: trial.paid.date, paidCents: trial.paid.amountCents },
      ],
      duplicateOf: [],
      evidenceTxIds: [trial.tx, ...paid].map((t) => t.id),
    };
  }
  if (merchant.trialProne && charges.length === 1) {
    const t = charges[0]!;
    if (t.amountCents < RULES.trial.minPaidCents) return null;
    if (diffDays(t.date, coverageEnd) > RULES.possibleTrialWindowDays) return null;
    return {
      seriesKey: groupKey,
      accountId,
      merchant,
      kind: "trial",
      cadence: "monthly",
      amountCents: t.amountCents,
      monthlyEquivalentCents: t.amountCents,
      firstCharge: t.date,
      lastCharge: t.date,
      nextExpected: nextExpectedDate(t.date, "monthly"),
      anchorDay: dayOfMonth(t.date),
      confidence: "low",
      ruleText: `One ${formatMoney(t.amountCents)} charge on ${formatShortDate(t.date)} from ${merchant.displayName}, a service known for trials that renew monthly; low confidence.`,
      flags: [{ type: "possible_trial", on: t.date, cents: t.amountCents }],
      duplicateOf: [],
      evidenceTxIds: [t.id],
    };
  }
  return null;
}

function markDuplicates(series: DetectedSeries[], accounts: Account[]): void {
  const ownerOf = new Map(accounts.map((a) => [a.id, a.ownerId]));
  const live = series.filter((s) => !s.flags.some((f) => f.type === "maybe_stopped"));
  for (const s of live) {
    for (const o of live) {
      if (o === s || o.merchant.key !== s.merchant.key) continue;
      if (o.accountId === s.accountId) s.duplicateOf.push({ seriesKey: o.seriesKey, reason: "two-plans" });
      else if (ownerOf.get(o.accountId) !== ownerOf.get(s.accountId)) s.duplicateOf.push({ seriesKey: o.seriesKey, reason: "two-members" });
    }
  }
}
