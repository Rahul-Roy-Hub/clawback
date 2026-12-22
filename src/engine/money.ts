import type { Cents } from "./types.js";

/**
 * Parse a money cell into signed integer cents, or null when unreadable.
 * Accepts -x, x-, (x), $ and other currency marks, thousands separators,
 * and a decimal comma (a comma followed by exactly 2 digits at the end).
 */
export function parseMoney(input: string): Cents | null {
  let s = input.trim();
  if (s === "") return null;
  let negative = false;
  if (/^\(.*\)$/u.test(s)) {
    negative = true;
    s = s.slice(1, -1).trim();
  }
  s = s.replace(/^(USD|US\$|\$|€|£)\s*/iu, "").replace(/\s*(USD|\$)$/iu, "").trim();
  if (s.startsWith("-")) {
    negative = !negative;
    s = s.slice(1).trim();
  } else if (s.startsWith("+")) {
    s = s.slice(1).trim();
  }
  if (s.endsWith("-")) {
    negative = !negative;
    s = s.slice(0, -1).trim();
  }
  s = s.replace(/^(USD|US\$|\$|€|£)\s*/iu, "").trim();
  s = s.replace(/[\s\u00a0']/gu, "");
  if (s === "") return null;

  let whole: string;
  let frac = "";
  if (/,\d{2}$/u.test(s) && !/\.\d+$/u.test(s)) {
    // Decimal comma: 1.234,56 or 12,99
    const [w, f] = s.split(/,(?=\d{2}$)/u) as [string, string];
    whole = w.replace(/\./gu, "");
    frac = f;
  } else {
    const parts = s.split(".");
    if (parts.length > 2) return null;
    whole = (parts[0] ?? "").replace(/,/gu, "");
    frac = parts[1] ?? "";
    // A thousands group must be 3 digits: 1,234 ok, 12,34 handled above, 1,2345 not.
    if (/,/u.test(parts[0] ?? "") && !/^\d{1,3}(,\d{3})+$/u.test(parts[0] ?? "")) return null;
  }
  if (!/^\d+$/u.test(whole) || !/^\d{0,2}$/u.test(frac)) return null;
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, "0") || "0");
  if (!Number.isSafeInteger(cents)) return null;
  return negative ? -cents : cents;
}

/** Parse money from a user's own words ("$13.99/mo", "13.99 a month", "$1"). */
export function parseMoneyWords(input: string): Cents | null {
  const m = /(?:\$|usd\s*)?\s*(\d{1,6}(?:[.,]\d{1,2})?)/iu.exec(input);
  if (!m || !m[1]) return null;
  return parseMoney(m[1]);
}

export function formatMoney(cents: Cents, opts: { sign?: boolean } = {}): string {
  const negative = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const whole = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/gu, ",");
  const frac = (abs % 100).toString().padStart(2, "0");
  const sign = negative ? "-" : opts.sign ? "+" : "";
  return `${sign}$${whole}.${frac}`;
}

/** Whole dollars, for headline yearly figures: $2,578. */
export function formatMoneyRound(cents: Cents): string {
  const dollars = Math.round(cents / 100);
  return `$${dollars.toString().replace(/\B(?=(\d{3})+(?!\d))/gu, ",")}`;
}
