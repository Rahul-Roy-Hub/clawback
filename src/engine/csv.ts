import { hashId } from "./hash.js";
import { parseMoney } from "./money.js";
import { readStatementDate, resolveNumericDate, type StatementDate } from "./dates.js";
import type { CsvProfile, IsoDate, RejectedRow, Transaction } from "./types.js";

// Reads any bank or card CSV export into transactions. Never drops a row silently:
// anything it can't read lands in `rejected` with a reason.

export const HEADER_SCAN_RECORDS = 10;

/** Descriptions that are money coming in, used to work out which sign a debit has. */
const INFLOW_RE =
  /\b(payment|thank you|refund|return|deposit|payroll|salary|transfer from|interest|reversal|cash ?back|direct dep|credit)\b/iu;

export interface CsvRecord {
  fields: string[];
  line: number;
  raw: string;
}

/** Quote-aware CSV tokenizer. Handles "" escapes and line breaks inside quotes. */
export function tokenize(text: string, delimiter: string): CsvRecord[] {
  const records: CsvRecord[] = [];
  let fields: string[] = [];
  let field = "";
  let inQuotes = false;
  let line = 1;
  let recordLine = 1;
  let recordStart = 0;
  const push = (end: number) => {
    fields.push(field);
    records.push({ fields, line: recordLine, raw: text.slice(recordStart, end).replace(/\r$/u, "") });
    fields = [];
    field = "";
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else {
        if (ch === "\n") line++;
        field += ch;
      }
      continue;
    }
    if (ch === '"' && field.trim() === "") {
      field = "";
      inQuotes = true;
    } else if (ch === delimiter) {
      fields.push(field);
      field = "";
    } else if (ch === "\n") {
      push(i);
      line++;
      recordLine = line;
      recordStart = i + 1;
    } else if (ch !== "\r") {
      field += ch;
    }
  }
  if (field !== "" || fields.length > 0) push(text.length);
  return records;
}

export function sniffDelimiter(text: string): "," | ";" | "\t" {
  const sample = text.split("\n").slice(0, 40).join("\n");
  let best: { d: "," | ";" | "\t"; score: number } = { d: ",", score: -1 };
  for (const d of [",", ";", "\t"] as const) {
    const counts = tokenize(sample, d)
      .map((r) => r.fields.length)
      .filter((n) => n >= 2);
    const freq = new Map<number, number>();
    for (const n of counts) freq.set(n, (freq.get(n) ?? 0) + 1);
    let score = 0;
    for (const [n, c] of freq) if (n >= 2) score = Math.max(score, c * (n >= 3 ? 2 : 1));
    if (score > best.score) best = { d, score };
  }
  return best.d;
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/gu, " ");

function pick(headers: string[], prefs: RegExp[]): number {
  for (const re of prefs) {
    const i = headers.findIndex((h) => re.test(h));
    if (i >= 0) return i;
  }
  return -1;
}

interface Columns {
  date: number;
  description: number;
  amount: number;
  debit: number;
  credit: number;
}

export function mapColumns(headerFields: string[]): Columns | null {
  const h = headerFields.map(norm);
  const date = pick(h, [/^date$/u, /^(transaction|trans\.?|txn) date$/u, /^(post|posted|posting) date$/u, /date/u]);
  const description = pick(h, [
    /^description$/u,
    /^details?$/u,
    /^(merchant|payee|narrative|name)$/u,
    /description|details|merchant|payee|narrative/u,
    /^memo$/u,
  ]);
  const amount = pick(h, [/^amount$/u, /^(transaction )?amount( \(usd\))?$/u, /amount/u]);
  const debit = pick(h, [/^debit$/u, /^(debits?|withdrawals?|money out|paid out|charges?)( amount)?$/u, /debit|withdrawal/u]);
  const credit = pick(h, [/^credit$/u, /^(credits?|deposits?|money in|paid in|payments?)( amount)?$/u, /credit|deposit/u]);
  if (date < 0 || description < 0) return null;
  if (debit >= 0 && credit >= 0) return { date, description, amount: -1, debit, credit };
  if (amount >= 0) return { date, description, amount, debit: -1, credit: -1 };
  return null;
}

export interface ParseOptions {
  fileName: string;
  accountId: string;
  /** The date order this account uses, if the family already told us. */
  dayFirst?: boolean;
  /** How debits were signed last time, used when a file is too small to tell. */
  debitSign?: "negative" | "positive";
}

export type ParseResult =
  | {
      ok: true;
      profile: CsvProfile;
      transactions: Transaction[];
      rejected: RejectedRow[];
      rowsRead: number;
      coverage: { from: IsoDate; to: IsoDate } | null;
    }
  | {
      ok: false;
      reason: "needs_date_order";
      message: string;
      samples: string[];
      profile: CsvProfile;
    }
  | { ok: false; reason: "empty" | "no_header" | "inconsistent_dates"; message: string };

interface Pending {
  rec: CsvRecord;
  date: StatementDate;
  description: string;
  signed: number;
  split: boolean;
}

export function parseStatement(input: string, opts: ParseOptions): ParseResult {
  const text = input.replace(/^\uFEFF/u, "").replace(/\r\n?/gu, "\n");
  if (text.trim() === "") return { ok: false, reason: "empty", message: "The file is empty." };
  const delimiter = sniffDelimiter(text);
  const records = tokenize(text, delimiter);

  let headerIdx = -1;
  let cols: Columns | null = null;
  for (let i = 0; i < Math.min(records.length, HEADER_SCAN_RECORDS); i++) {
    cols = mapColumns(records[i]!.fields);
    if (cols) {
      headerIdx = i;
      break;
    }
  }
  if (!cols || headerIdx < 0) {
    return {
      ok: false,
      reason: "no_header",
      message: `No header row with a date, a description and an amount (or debit and credit) column in the first ${HEADER_SCAN_RECORDS} lines.`,
    };
  }
  const header = records[headerIdx]!;
  const rejected: RejectedRow[] = [];
  for (const rec of records.slice(0, headerIdx)) {
    if (rec.fields.every((f) => f.trim() === "")) continue;
    rejected.push({ file: opts.fileName, line: rec.line, raw: rec.raw, reason: "above the header row (statement preamble)" });
  }

  const pending: Pending[] = [];
  let rowsRead = 0;
  for (const rec of records.slice(headerIdx + 1)) {
    if (rec.fields.every((f) => f.trim() === "")) continue;
    rowsRead++;
    const reject = (reason: string) => rejected.push({ file: opts.fileName, line: rec.line, raw: rec.raw, reason });
    const extra = rec.fields.slice(header.fields.length);
    if (rec.fields.length < header.fields.length || extra.some((f) => f.trim() !== "")) {
      reject(`expected ${header.fields.length} columns, found ${rec.fields.length}`);
      continue;
    }
    const dateCell = rec.fields[cols.date] ?? "";
    const date = readStatementDate(dateCell);
    if (date.kind === "bad") {
      reject(`unreadable date "${dateCell.trim()}"`);
      continue;
    }
    const description = (rec.fields[cols.description] ?? "").trim().replace(/\s+/gu, " ");
    if (description === "") {
      reject("no description");
      continue;
    }
    if (cols.amount >= 0) {
      const cell = rec.fields[cols.amount] ?? "";
      const cents = parseMoney(cell);
      if (cents === null) {
        reject(`unreadable amount "${cell.trim()}"`);
        continue;
      }
      pending.push({ rec, date, description, signed: cents, split: false });
    } else {
      const dCell = (rec.fields[cols.debit] ?? "").trim();
      const cCell = (rec.fields[cols.credit] ?? "").trim();
      if (dCell === "" && cCell === "") {
        reject("no amount in the debit or credit column");
        continue;
      }
      const d = dCell === "" ? 0 : parseMoney(dCell);
      const c = cCell === "" ? 0 : parseMoney(cCell);
      if (d === null || c === null) {
        reject(`unreadable amount "${d === null ? dCell : cCell}"`);
        continue;
      }
      // Debits are positive in ClawBack; credits negative.
      pending.push({ rec, date, description, signed: Math.abs(d) - Math.abs(c), split: true });
    }
  }

  // Date order: detect from the data; ask once per account when it can't be told.
  const numeric = pending.filter((p) => p.date.kind === "numeric").map((p) => p.date as Extract<StatementDate, { kind: "numeric" }>);
  const dayFirstEvidence = numeric.some((d) => d.a > 12);
  const monthFirstEvidence = numeric.some((d) => d.b > 12);
  let dayFirst: boolean | undefined;
  if (numeric.length > 0) {
    if (dayFirstEvidence && monthFirstEvidence) {
      return {
        ok: false,
        reason: "inconsistent_dates",
        message: "Some dates only make sense day-first and others only month-first, so the date column can't be trusted.",
      };
    }
    if (dayFirstEvidence) dayFirst = true;
    else if (monthFirstEvidence) dayFirst = false;
    else if (opts.dayFirst !== undefined) dayFirst = opts.dayFirst;
    else {
      const profile = buildProfile(delimiter, header, cols, headerIdx, undefined, undefined);
      return {
        ok: false,
        reason: "needs_date_order",
        message: "Every date in this file could be read either way (like 03/04). Is it month first (US) or day first?",
        samples: pending.slice(0, 3).map((p) => p.rec.fields[cols!.date]!.trim()),
        profile,
      };
    }
  }

  // Sign: in a single amount column, debits are whichever sign most spending rows have.
  let debitSign: "negative" | "positive" | undefined;
  if (cols.amount >= 0) {
    const spending = pending.filter((p) => !INFLOW_RE.test(p.description) && p.signed !== 0);
    const neg = spending.filter((p) => p.signed < 0).length;
    const pos = spending.length - neg;
    if (spending.length >= 5) debitSign = neg >= pos ? "negative" : "positive";
    else debitSign = opts.debitSign ?? "negative";
  }

  const transactions: Transaction[] = [];
  const occurrences = new Map<string, number>();
  for (const p of pending) {
    const iso = p.date.kind === "iso" ? p.date.iso : resolveNumericDate(p.date as { a: number; b: number; y: number }, dayFirst ?? false);
    if (!iso) {
      rejected.push({ file: opts.fileName, line: p.rec.line, raw: p.rec.raw, reason: `impossible date "${p.rec.fields[cols.date]!.trim()}"` });
      continue;
    }
    const amountCents = p.split ? p.signed : debitSign === "negative" ? -p.signed : p.signed;
    const base = `${opts.accountId}|${iso}|${p.description.toUpperCase()}|${amountCents}`;
    const n = (occurrences.get(base) ?? 0) + 1;
    occurrences.set(base, n);
    transactions.push({
      id: hashId(`${base}|${n}`),
      accountId: opts.accountId,
      date: iso,
      descriptorRaw: p.description,
      amountCents,
      currency: "USD",
      sourceFile: opts.fileName,
      sourceLine: p.rec.line,
    });
  }
  transactions.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : x.sourceLine - y.sourceLine));
  rejected.sort((x, y) => x.line - y.line);
  const coverage = transactions.length
    ? { from: transactions[0]!.date, to: transactions[transactions.length - 1]!.date }
    : null;
  return {
    ok: true,
    profile: buildProfile(delimiter, header, cols, headerIdx, debitSign, dayFirst),
    transactions,
    rejected,
    rowsRead,
    coverage,
  };
}

function buildProfile(
  delimiter: "," | ";" | "\t",
  header: CsvRecord,
  cols: Columns,
  headerIdx: number,
  debitSign: "negative" | "positive" | undefined,
  dayFirst: boolean | undefined,
): CsvProfile {
  const name = (i: number) => (i >= 0 ? header.fields[i]!.trim() : undefined);
  const profile: CsvProfile = {
    delimiter,
    headerLine: header.line,
    dateColumn: name(cols.date)!,
    descriptionColumn: name(cols.description)!,
  };
  if (cols.amount >= 0) profile.amountColumn = name(cols.amount)!;
  if (cols.debit >= 0) profile.debitColumn = name(cols.debit)!;
  if (cols.credit >= 0) profile.creditColumn = name(cols.credit)!;
  if (debitSign) profile.debitSign = debitSign;
  if (dayFirst !== undefined) profile.dayFirst = dayFirst;
  void headerIdx;
  return profile;
}
