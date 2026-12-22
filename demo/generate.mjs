// Generates the fictional Rivera household's statements (SAMPLE DATA ONLY).
// Deterministic: the same seed always writes the same files.
//
//   node demo/generate.mjs
//
// Brand names appear only as merchant descriptors. Prices are illustrative.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DAY = 86_400_000;
const d = (iso) => Date.parse(`${iso}T00:00:00Z`);
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const addDays = (s, n) => iso(d(s) + n * DAY);
function monthly(day, from, to) {
  const out = [];
  let [y, m] = from.split("-").map(Number);
  for (;;) {
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const s = iso(Date.UTC(y, m - 1, Math.min(day, last)));
    if (s > to) break;
    if (s >= from) out.push(s);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}
function every(days, first, to) {
  const out = [];
  for (let s = first; s <= to; s = addDays(s, days)) out.push(s);
  return out;
}

/** Noise: ordinary spending with amounts that never repeat exactly. */
function noise(rand, from, to, specs) {
  const out = [];
  for (const spec of specs) {
    let s = addDays(from, Math.floor(rand() * spec.gap[0]));
    while (s <= to) {
      const cents = Math.round((spec.min + rand() * (spec.max - spec.min)) * 100);
      const desc = typeof spec.desc === "function" ? spec.desc(rand) : spec.desc;
      out.push({ date: s, desc, cents: cents + (cents % 100 === 0 ? 7 : 0), credit: false });
      s = addDays(s, spec.gap[0] + Math.floor(rand() * (spec.gap[1] - spec.gap[0] + 1)));
    }
  }
  return out;
}

const code = (rand, n = 7) =>
  Array.from({ length: n }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(rand() * 32)]).join("");

// ------------------------------------------------------------------ Maya's checking

function mayaTransactions(from, to, rand, { january = false } = {}) {
  const tx = [];
  const add = (dates, desc, cents) => dates.filter((s) => s >= from && s <= to).forEach((s) => tx.push({ date: s, desc, cents, credit: false }));
  add(monthly(5, from, to), "NETFLIX.COM 866-579-7172 CA", 1549);
  add(monthly(12, from, to).filter((s) => s < "2026-10-01"), "Spotify USA 877-778-1161", 1199);
  add(monthly(12, from, to).filter((s) => s >= "2026-10-01"), "Spotify USA 877-778-1161", 1299);
  add(monthly(22, from, to), "APL* ICLOUD STORAGE 866-712-7753 CA", 299);
  add(monthly(9, from, to), "MICROSOFT*XBOX GAME PASS 425-681-4800 WA", 1999);
  add(["2026-11-10"], "MICROSOFT*XBOX GAME PASS 425-681-4800 WA", 1999); // charged twice
  if (!january) {
    // Cancelled during the demo, so January has none of these.
    add(monthly(1, from, to), "GOOGLE *YouTubePremium g.co/helppay#", 1399);
    add(["2026-10-26"], "HELLOFRESH 646-846-3663 NY", 149); // first box, trial price
    add(every(7, "2026-11-02", to), "HELLOFRESH 646-846-3663 NY", 4796);
    add(["2026-08-14"], "METRO HERALD DIGITAL", 100); // $1 trial
    add(monthly(14, "2026-09-01", to), "METRO HERALD DIGITAL", 1799);
    add(["2026-07-25", "2026-08-25", "2026-09-25"], "PARAMOUNT+ 888-274-5343", 799); // then nothing
  } else {
    add(monthly(14, from, to), "METRO HERALD DIGITAL", 1799);
  }
  // Recurring, but not subscriptions: pay and a savings transfer.
  for (const s of every(14, "2026-07-03", to)) if (s >= from) tx.push({ date: s, desc: "ACME CORP PAYROLL PPD", cents: 245000, credit: true });
  add(monthly(2, from, to), "ONLINE TRANSFER TO SAV XXXX4821", 30000);
  tx.push(
    ...noise(rand, from, to, [
      { desc: (r) => `KROGER #0${600 + Math.floor(r() * 40)}`, min: 38, max: 186, gap: [5, 9] },
      { desc: "SHELL OIL 57444081", min: 31, max: 64, gap: [8, 13] },
      { desc: (r) => (r() < 0.5 ? "CHIPOTLE 2211" : "OLIVE GARDEN #1034"), min: 14, max: 78, gap: [6, 15] },
      { desc: (r) => `AMZN MKTP US*${code(r, 6)}`, min: 9, max: 120, gap: [7, 20] },
      { desc: "TARGET 00012345", min: 12, max: 140, gap: [10, 21] },
      { desc: "PGE WEB ONLINE", min: 88, max: 214, gap: [28, 33] },
      { desc: "CITY OF PORTLAND WATER", min: 41, max: 96, gap: [28, 33] },
    ]),
  );
  // Every statement ends with a grocery run on its last day, so it clearly covers that day.
  tx.push({ date: to, desc: "KROGER #0614", cents: 6342 + Math.floor(rand() * 900), credit: false });
  return tx;
}

function writeMaya(file, tx, { garble } = {}) {
  const lines = ["Date,Description,Amount"];
  tx.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.desc.localeCompare(b.desc)));
  let garbled = false;
  for (const t of tx) {
    const [y, m, dd] = t.date.split("-");
    const amt = ((t.credit ? 1 : -1) * t.cents) / 100;
    const desc = t.desc.includes(",") ? `"${t.desc}"` : t.desc;
    lines.push(`${m}/${dd}/${y},${desc},${amt.toFixed(2)}`);
    if (garble && !garbled && t.date >= garble) {
      // A row a bank export mangled: the letter O instead of a zero. It must be set aside, not dropped.
      lines.push(`${m}/${dd}/${y},TARGET 00012345,-4O.17`);
      garbled = true;
    }
  }
  fs.writeFileSync(file, lines.join("\r\n") + "\r\n");
}

// ------------------------------------------------------------------ Sam's credit card

function samTransactions(from, to, rand, { january = false } = {}) {
  const tx = [];
  const add = (dates, desc, cents) => dates.filter((s) => s >= from && s <= to).forEach((s) => tx.push({ date: s, desc, cents, credit: false }));
  add(monthly(2, from, to), "GOOGLE *YouTube Premium g.co/helppay#", 1399);
  if (!january) {
    add(["2025-01-14"], `AUDIBLE*${code(rand)} AMZN.COM/BILL NJ`, 14950);
    add(["2026-01-14"], `AUDIBLE*${code(rand)} AMZN.COM/BILL NJ`, 14950);
    add(monthly(3, "2025-01-01", "2026-08-31"), "HULU.COM/BILL HULU.COM CA", 1799);
    add(["2026-12-03"], "HULU.COM/BILL HULU.COM CA", 1799); // came back
  } else {
    add(["2027-01-03"], "HULU.COM/BILL HULU.COM CA", 1799); // zombie: the cancellation didn't stick
  }
  add(every(28, "2025-01-06", to), "IRONWORKS FITNESS #0042", 3900);
  add(monthly(1, "2026-06-01", to), "PAYPAL *PATREON", 500);
  for (const s of monthly(20, from, to)) tx.push({ date: s, desc: "AUTOPAY PAYMENT - THANK YOU", cents: 40000 + Math.floor(rand() * 90000), credit: true });
  tx.push(
    ...noise(rand, from, to, [
      { desc: (r) => `UBER *TRIP ${code(r, 5)}`, min: 9, max: 46, gap: [6, 16] },
      { desc: "STARBUCKS STORE 05521", min: 4, max: 11, gap: [2, 6] },
      { desc: "COSTCO WHSE #0123", min: 64, max: 310, gap: [12, 24] },
      { desc: "SQ *BLUE BOTTLE COFFEE", min: 5, max: 14, gap: [5, 12] },
      { desc: "THE HOME DEPOT #4417", min: 18, max: 260, gap: [20, 45] },
    ]),
  );
  if (!january) {
    tx.push({ date: "2025-06-18", desc: "DELTA AIR 0062384715920", cents: 48620, credit: false });
    tx.push({ date: "2025-06-25", desc: "AMAZON.COM REFUND", cents: 3499, credit: true });
  }
  tx.push({ date: to, desc: "STARBUCKS STORE 05521", cents: 587, credit: false });
  return tx;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function writeSam(file, tx, from, to) {
  const money = (c) => `$${(c / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/gu, ",")}`;
  const us = (s) => `${s.slice(5, 7)}/${s.slice(8, 10)}/${s.slice(0, 4)}`;
  const lines = [
    '"Rivera Family Rewards Card (SAMPLE DATA)"',
    '"Card ending 0000"',
    `"Statement period: ${us(from)} to ${us(to)}"`,
    "Transaction Date,Details,Debit,Credit",
  ];
  tx.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.desc.localeCompare(b.desc)));
  for (const t of tx) {
    const [y, m, dd] = t.date.split("-");
    const date = `${dd} ${MONTHS[Number(m) - 1]} ${y}`;
    lines.push(`"${date}","${t.desc}","${t.credit ? "" : money(t.cents)}","${t.credit ? money(t.cents) : ""}"`);
  }
  fs.writeFileSync(file, lines.join("\n") + "\n");
}

// ------------------------------------------------------------------ write everything

const out = (...p) => path.join(here, ...p);
fs.mkdirSync(out("statements"), { recursive: true });
fs.mkdirSync(out("january"), { recursive: true });
fs.mkdirSync(out("receipts"), { recursive: true });

const mayaAll = mayaTransactions("2026-07-01", "2026-12-18", mulberry32(20261218));
// Two overlapping exports (Jul–Oct and Sep–Dec): the overlap must de-duplicate.
writeMaya(out("statements", "maya-checking-2026-07-to-10.csv"), mayaAll.filter((t) => t.date <= "2026-10-31"));
writeMaya(out("statements", "maya-checking-2026-09-to-12.csv"), mayaAll.filter((t) => t.date >= "2026-09-01"), { garble: "2026-11-07" });
writeSam(out("statements", "sam-card-2025-01-to-2026-12.csv"), samTransactions("2025-01-01", "2026-12-18", mulberry32(7)), "2025-01-01", "2026-12-18");
writeMaya(out("january", "maya-checking-2027-01.csv"), mayaTransactions("2026-12-19", "2027-01-06", mulberry32(2027), { january: true }));
writeSam(out("january", "sam-card-2027-01.csv"), samTransactions("2026-12-19", "2027-01-06", mulberry32(2028), { january: true }), "2026-12-19", "2027-01-06");

fs.writeFileSync(
  out("receipts", "disney-plus-trial.txt"),
  [
    "---------- Forwarded message ----------",
    "Subject: Your Disney+ free trial has started (SAMPLE RECEIPT)",
    "To: sam.rivera@example.com",
    "",
    "Hi Sam,",
    "",
    "Your 7-day free trial started on December 19, 2026.",
    "When your trial ends, your plan renews at $13.99/month unless you cancel before then.",
    "",
    "Plan: Disney+ Premium (monthly)",
    "Payment method: card ending 0000",
    "",
    "This is a fictional receipt made for the ClawBack demo. It is not from Disney.",
    "",
  ].join("\n"),
);
console.log("Sample household written to", here);
