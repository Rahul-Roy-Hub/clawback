import type { Cadence, IsoDate, Settings } from "./types.js";

// All date maths uses UTC midnight so time zones never shift a calendar day.

const DAY_MS = 86_400_000;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function isoFromParts(y: number, m: number, d: number): IsoDate | null {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1900 || y > 2200) return null;
  const t = Date.UTC(y, m - 1, d);
  const dt = new Date(t);
  if (dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

export function toMs(iso: IsoDate): number {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d);
}

export function fromMs(ms: number): IsoDate {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(iso: IsoDate, days: number): IsoDate {
  return fromMs(toMs(iso) + days * DAY_MS);
}

/** b − a in whole days. */
export function diffDays(a: IsoDate, b: IsoDate): number {
  return Math.round((toMs(b) - toMs(a)) / DAY_MS);
}

/** Add calendar months, aiming for `anchorDay` (default: the date's own day), clamped to month end. */
export function addMonths(iso: IsoDate, months: number, anchorDay?: number): IsoDate {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  const day = Math.min(anchorDay ?? d, lastDay);
  return fromMs(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), day));
}

export function weekday(iso: IsoDate): number {
  return new Date(toMs(iso)).getUTCDay();
}

export function dayOfMonth(iso: IsoDate): number {
  return Number(iso.slice(8, 10));
}

/** "Fri Dec 25" */
export function formatDay(iso: IsoDate): string {
  const dt = new Date(toMs(iso));
  return `${WEEKDAY_NAMES[dt.getUTCDay()]} ${MONTH_NAMES[dt.getUTCMonth()]} ${dt.getUTCDate()}`;
}

/** "Dec 25" */
export function formatShortDate(iso: IsoDate): string {
  const dt = new Date(toMs(iso));
  return `${MONTH_NAMES[dt.getUTCMonth()]} ${dt.getUTCDate()}`;
}

export function cadenceDays(cadence: Cadence): number {
  switch (cadence) {
    case "weekly":
      return 7;
    case "4-weekly":
      return 28;
    case "monthly":
      return 30.4;
    case "annual":
      return 365;
  }
}

export function nextExpectedDate(last: IsoDate, cadence: Cadence, anchorDay?: number): IsoDate {
  switch (cadence) {
    case "weekly":
      return addDays(last, 7);
    case "4-weekly":
      return addDays(last, 28);
    case "monthly":
      return addMonths(last, 1, anchorDay);
    case "annual":
      return addMonths(last, 12, anchorDay);
  }
}

/** "Today" for the household: the demo clock if set, else the real date in its time zone. */
export function householdToday(settings: Pick<Settings, "demoToday" | "timeZone">, now: Date = new Date()): IsoDate {
  if (settings.demoToday) return settings.demoToday;
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: settings.timeZone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    return `${get("year")}-${get("month")}-${get("day")}`;
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

// ---------------------------------------------------------------- statement dates

export type StatementDate =
  | { kind: "iso"; iso: IsoDate }
  | { kind: "numeric"; a: number; b: number; y: number }
  | { kind: "bad" };

function fullYear(y: number): number {
  return y < 100 ? 2000 + y : y;
}

function monthIndex(word: string): number | null {
  const i = MONTHS.indexOf(word.slice(0, 3).toLowerCase());
  return i >= 0 ? i + 1 : null;
}

/** Read a statement date cell. Numeric a/b/yyyy dates stay unresolved until the date order is known. */
export function readStatementDate(cell: string): StatementDate {
  const s = cell.trim().replace(/\s+/gu, " ");
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T].*)?$/u.exec(s);
  if (m) {
    const iso = isoFromParts(Number(m[1]), Number(m[2]), Number(m[3]));
    return iso ? { kind: "iso", iso } : { kind: "bad" };
  }
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})(?: .*)?$/u.exec(s);
  if (m) return { kind: "numeric", a: Number(m[1]), b: Number(m[2]), y: fullYear(Number(m[3])) };
  // 03 Dec 2026, 3-Dec-26
  m = /^(\d{1,2})[ -]([A-Za-z]{3,9})\.?[ -,]*(\d{2}|\d{4})$/u.exec(s);
  if (m) {
    const mi = monthIndex(m[2]!);
    const iso = mi ? isoFromParts(fullYear(Number(m[3])), mi, Number(m[1])) : null;
    return iso ? { kind: "iso", iso } : { kind: "bad" };
  }
  // Dec 03, 2026
  m = /^([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4})$/u.exec(s);
  if (m) {
    const mi = monthIndex(m[1]!);
    const iso = mi ? isoFromParts(Number(m[3]), mi, Number(m[2])) : null;
    return iso ? { kind: "iso", iso } : { kind: "bad" };
  }
  return { kind: "bad" };
}

export function resolveNumericDate(d: { a: number; b: number; y: number }, dayFirst: boolean): IsoDate | null {
  return dayFirst ? isoFromParts(d.y, d.b, d.a) : isoFromParts(d.y, d.a, d.b);
}

// ---------------------------------------------------------------- the user's own words

/**
 * Turn a person's date words into a date: "today", "yesterday", "Dec 20", "20 December",
 * "Saturday" (the most recent one, or today), "2026-12-20", "12/20".
 * Numeric m/d is read US-style because the household is in USD; ISO is preferred.
 */
export function parseDateWords(words: string, today: IsoDate): IsoDate | null {
  const s = words.trim().toLowerCase().replace(/[,.]/gu, " ").replace(/\s+/gu, " ").replace(/^(on|from|started|starting) /u, "");
  if (s === "" ) return null;
  if (s === "today" || s === "now" || s === "this morning" || s === "tonight") return today;
  if (s === "yesterday") return addDays(today, -1);
  if (s === "tomorrow") return addDays(today, 1);
  let m = /^(\d+) days? ago$/u.exec(s);
  if (m) return addDays(today, -Number(m[1]));
  m = /^(?:last )?(sun|mon|tue|wed|thu|fri|sat)[a-z]*$/u.exec(s);
  if (m) {
    const target = WEEKDAYS.indexOf(m[1]!);
    const back = (weekday(today) - target + 7) % 7;
    return addDays(today, s.startsWith("last ") && back === 0 ? -7 : -back);
  }
  const iso = readStatementDate(s);
  if (iso.kind === "iso") return iso.iso;
  const year = Number(today.slice(0, 4));
  const pickYear = (mi: number, d: number): IsoDate | null => {
    // A date without a year means the nearest one: within ~6 months of today.
    const cands = [year - 1, year, year + 1]
      .map((y) => isoFromParts(y, mi, d))
      .filter((x): x is IsoDate => x !== null);
    cands.sort((x, y) => Math.abs(diffDays(today, x)) - Math.abs(diffDays(today, y)));
    return cands[0] ?? null;
  };
  m = /^([a-z]{3,9}) (\d{1,2})(?:st|nd|rd|th)?(?: (\d{4}))?$/u.exec(s);
  if (m && monthIndex(m[1]!)) {
    const mi = monthIndex(m[1]!)!;
    return m[3] ? isoFromParts(Number(m[3]), mi, Number(m[2])) : pickYear(mi, Number(m[2]));
  }
  m = /^(\d{1,2})(?:st|nd|rd|th)? (?:of )?([a-z]{3,9})(?: (\d{4}))?$/u.exec(s);
  if (m && monthIndex(m[2]!)) {
    const mi = monthIndex(m[2]!)!;
    return m[3] ? isoFromParts(Number(m[3]), mi, Number(m[1])) : pickYear(mi, Number(m[1]));
  }
  m = /^(\d{1,2})\/(\d{1,2})$/u.exec(s);
  if (m) return pickYear(Number(m[1]), Number(m[2]));
  if (iso.kind === "numeric") return resolveNumericDate(iso, false);
  return null;
}

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fourteen: 14, thirty: 30,
};

/** Trial length from words: "7 days", "7-day", "one week", "2 weeks", "1 month", "a year". */
export function parseLengthWords(words: string): { days: number } | { months: number } | null {
  const s = words.trim().toLowerCase().replace(/-/gu, " ").replace(/\s+/gu, " ");
  const m = /(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fourteen|thirty)\s*(day|week|month|year|mo|wk|d)s?\b/u.exec(s);
  if (!m) return null;
  const n = /^\d+$/u.test(m[1]!) ? Number(m[1]) : NUMBER_WORDS[m[1]!];
  if (!n || n <= 0 || n > 400) return null;
  switch (m[2]) {
    case "day":
    case "d":
      return { days: n };
    case "week":
    case "wk":
      return { days: n * 7 };
    case "month":
    case "mo":
      return { months: n };
    case "year":
      return { months: n * 12 };
    default:
      return null;
  }
}

export function addLength(start: IsoDate, length: { days: number } | { months: number }): IsoDate {
  return "days" in length ? addDays(start, length.days) : addMonths(start, length.months);
}
