// Writes the HELD-OUT household: fictional, shaped differently from the sample, used only in tests.
// Semicolon CSV with day-first dates and decimal commas; tab-separated file with positive debits,
// credits in parentheses and a trailing-minus refund.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const DAY = 86_400_000;
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const add = (s, n) => iso(Date.parse(s + "T00:00:00Z") + n * DAY);
const monthly = (day, from, to) => {
  const out = [];
  for (let [y, m] = from.split("-").map(Number); ; ) {
    const s = iso(Date.UTC(y, m - 1, Math.min(day, new Date(Date.UTC(y, m, 0)).getUTCDate())));
    if (s > to) break;
    if (s >= from) out.push(s);
    if (++m > 12) { m = 1; y++; }
  }
  return out;
};
const every = (n, first, to) => { const o = []; for (let s = first; s <= to; s = add(s, n)) o.push(s); return o; };
let seed = 99;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

// Joint account, Mar–Nov 2026: "Booking date;Payee;Amount", dd/mm/yyyy, decimal comma, debits negative.
const A = [];
const a = (dates, payee, cents) => dates.forEach((d) => A.push([d, payee, -cents]));
a(monthly(3, "2026-03-01", "2026-11-30"), "SPOTIFY P1A2B3C4", 1199);
a(monthly(17, "2026-03-01", "2026-11-30"), "SPOTIFY P1A2B3C4", 1699);
a(monthly(6, "2026-03-01", "2026-07-31"), "PLANET FITNESS CLUB 0412", 1000);
a(monthly(6, "2026-08-01", "2026-11-30"), "PLANET FITNESS CLUB 0412", 1500);
a(monthly(8, "2026-03-01", "2026-06-30"), "DUOLINGO INC", 1299);
a(every(7, "2026-09-05", "2026-11-30"), "SUNRISE BAKERY BREAD CLUB", 1200);
a(["2026-11-20"], "PEACOCK TV LLC", 799);
a(monthly(15, "2026-03-01", "2026-11-30"), "AMAZON PRIME*2K4L71", 1499);
a(monthly(1, "2026-03-01", "2026-11-30"), "RENT PAYMENT OAKWOOD APTS", 195000);
a(monthly(25, "2026-03-01", "2026-11-30"), "TRANSFER TO JOINT SAVINGS", 25000);
for (const d of every(15, "2026-03-13", "2026-11-30")) A.push([d, "SALARY NORTHWIND LTD", 310000]);
for (let d = "2026-03-02"; d <= "2026-11-30"; d = add(d, 4 + Math.floor(rnd() * 5))) A.push([d, "WHOLE FOODS MKT #10234", -(2000 + Math.floor(rnd() * 15000) + 3)]);
A.push(["2026-11-30", "WHOLE FOODS MKT #10234", -8817]);
A.sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
const euro = (c) => {
  const neg = c < 0; const v = Math.abs(c);
  const whole = Math.floor(v / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/gu, ".");
  return `${neg ? "-" : ""}${whole},${String(v % 100).padStart(2, "0")}`;
};
const dmy = (s) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
fs.writeFileSync(path.join(here, "joint.csv"), "\uFEFFBooking date;Payee;Amount\n" + A.map(([d, p, c]) => `${dmy(d)};${p};${euro(c)}`).join("\n") + "\n");

// Ines's card, Nov 2025 – Nov 2026: tab-separated, ISO dates, debits positive, credits in parentheses.
const B = [];
const b = (dates, m, cents) => dates.forEach((d) => B.push([d, m, (cents / 100).toFixed(2)]));
b(every(28, "2025-11-05", "2026-11-30"), "NYTIMES*NYTDIGITAL", 1700);
b(["2025-11-12", "2026-11-12"], "COSTCO *ANNUAL MEMBERSHIP", 6500);
b(monthly(9, "2025-11-01", "2026-11-30"), "PAYPAL *8473629", 999);
b(monthly(21, "2025-11-01", "2026-11-30"), "AMAZON PRIME*8H3MX2", 1499);
b(["2026-10-25"], "MAX.COM 855-442-6629", 0);
b(["2026-11-24"], "MAX.COM 855-442-6629", 1699);
for (let d = "2025-11-03"; d <= "2026-11-30"; d = add(d, 3 + Math.floor(rnd() * 6))) B.push([d, "TRADER JOE S #123", ((1500 + Math.floor(rnd() * 9000) + 1) / 100).toFixed(2)]);
for (const d of monthly(28, "2025-11-01", "2026-11-30")) B.push([d, "PAYMENT RECEIVED - THANK YOU", "(500.00)"]);
B.push(["2026-04-02", "LYFT RIDE REFUND", "15.00-"]);
B.push(["2026-11-30", "TRADER JOE S #123", "43.18"]);
B.sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
fs.writeFileSync(path.join(here, "ines-card.tsv"), "Date\tMerchant\tAmount\r\n" + B.map((r) => r.join("\t")).join("\r\n") + "\r\n");
console.log("held-out fixtures written");
