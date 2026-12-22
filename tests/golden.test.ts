import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadSampleHousehold, projection, type SampleManifest } from "../src/demo.js";
import {
  createHousehold,
  decide,
  findMember,
  importStatement,
  logTrial,
  runDue,
  setDemoToday,
  setOwner,
  setupHousehold,
  totals,
} from "../src/engine/ledger.js";
import type { Household, Subscription } from "../src/engine/types.js";

const demo = path.resolve(__dirname, "../demo");
const read = (p: string) => fs.readFileSync(path.join(demo, p), "utf8");
const manifest = JSON.parse(read("household.json")) as SampleManifest;
const expected = JSON.parse(read("expected.json"));
const expectedJan = JSON.parse(read("expected-january.json"));
const NOW = new Date("2026-12-19T18:00:00Z");

function strip(p: ReturnType<typeof projection>) {
  return p.map(({ name: _name, ...rest }) => rest);
}
const sortKey = (x: { account: string | null; merchant: string; amountCents: number }) => `${x.account}|${x.merchant}|${x.amountCents}`;

describe("sample household (golden)", () => {
  const { household, summaries } = loadSampleHousehold(manifest, read, NOW);

  it("finds exactly the planted subscriptions", () => {
    const want = [...expected.subscriptions].sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
    expect(strip(projection(household))).toEqual(want);
  });

  it("sets aside unreadable rows with reasons and de-duplicates overlapping exports", () => {
    const rejected = summaries.flatMap((s) => s.rejected.map((r) => ({ file: r.file, reason: r.reason })));
    expect(rejected.filter((r) => r.reason.startsWith("unreadable amount"))).toEqual([expected.rejected[0]]);
    expect(rejected.filter((r) => r.reason.includes("preamble"))).toHaveLength(3);
    const overlap = summaries[1]!;
    expect(overlap.duplicates).toBeGreaterThan(40);
    expect(overlap.added + overlap.duplicates + overlap.rejected.length).toBe(overlap.rowsRead);
  });

  it("matches the headline counts", () => {
    const t = totals(household);
    expect(t.foundCount).toBe(expected.foundCount);
    expect(t.needOwner).toBe(expected.needOwner);
    expect(t.leaksYearlyCents).toBeGreaterThan(0);
    expect(t.clawedBackYearlyCents).toBe(0);
  });

  it("keeps every evidence line traceable to its file and line", () => {
    for (const s of household.subscriptions) {
      expect(s.evidenceTxIds.length).toBeGreaterThan(0);
      for (const id of s.evidenceTxIds) {
        const tx = household.transactions.find((t) => t.id === id)!;
        expect(tx.sourceFile).toMatch(/\.csv$/u);
        expect(tx.sourceLine).toBeGreaterThan(0);
      }
    }
  });

  it("is idempotent: importing the same statements again changes nothing", () => {
    let h = household;
    for (const st of manifest.statements) {
      const r = importStatement(h, { text: read(st.file), fileName: st.file.split("/").pop()!, accountId: st.accountId, now: NOW });
      expect(r.summary.added).toBe(0);
      expect(r.summary.newSubscriptionIds).toEqual([]);
      h = r.household;
    }
    expect(projection(h)).toEqual(projection(household));
  });
});

/** The demo script from the design (section 7.10), end to end. */
describe("demo script through January verification", () => {
  const byKey = (h: Household, key: string): Subscription => {
    const [account, merchant] = key.split("|");
    const s = h.subscriptions.find((x) => String(x.accountId) === account && x.merchantKey === merchant);
    if (!s) throw new Error(`missing ${key}`);
    return s;
  };
  const as = (h: Household, name: string) => ({ memberId: findMember(h, name)!.id, via: "demo-override" as const });

  let h = loadSampleHousehold(manifest, read, NOW).household;

  it("runs the whole story", () => {
    // 3. Decide
    h = setOwner(h, { subId: byKey(h, "maya-checking|xbox").id, ownerId: "leo", actor: as(h, "Leo"), now: NOW }).household;
    for (const [key, who] of [
      ["maya-checking|youtube-premium", "Maya"],
      ["sam-card|hulu", "Sam"],
      ["maya-checking|hellofresh", "Maya"],
    ] as const) {
      h = decide(h, { subId: byKey(h, key).id, action: "cancel", actor: as(h, who), now: NOW }).household;
      expect(byKey(h, key).status).toBe("cancel_claimed");
      h = decide(h, { subId: byKey(h, key).id, action: "done", actor: as(h, who), now: NOW }).household;
      expect(byKey(h, key).status).toBe("cancelled_unverified");
    }
    // The duplicate is settled once one side is cancelled.
    expect(byKey(h, "sam-card|youtube-premium").status).toBe("active");

    // 4. Trial from a forwarded receipt: the snippets must appear in the receipt word for word.
    const receipt = read("receipts/disney-plus-trial.txt");
    const logged = logTrial(h, {
      service: "Disney+",
      start: "December 19, 2026",
      length: "7-day",
      price: "$13.99/month",
      memberId: "sam",
      sourceText: receipt,
      actor: as(h, "Sam"),
      now: NOW,
    });
    h = logged.household;
    expect(logged.sub.cancelBy).toBe("2026-12-25");
    expect(logged.sub.trialEnd).toBe("2026-12-26");
    expect(logged.note).toContain("Cancel by Fri Dec 25");

    // 5. Alarm on Thu Dec 24
    h = setDemoToday(h, "2026-12-24", NOW).household;
    const due = runDue(h, NOW);
    h = due.household;
    expect(due.due).toContainEqual({ kind: "trial_alarm", subId: logged.sub.id, daysLeft: 1, snoozed: false });
    expect(runDue(h, NOW).due.filter((d) => d.kind === "trial_alarm")).toEqual([]); // not twice
    h = decide(h, { subId: logged.sub.id, action: "claim", actor: as(h, "Leo"), now: NOW }).household;
    h = decide(h, { subId: logged.sub.id, action: "done", actor: as(h, "Leo"), now: NOW }).household;

    // 7. Verification on Wed Jan 6, with the January statements
    h = setDemoToday(h, "2027-01-06", NOW).household;
    const verified: string[] = [];
    const zombies: string[] = [];
    for (const st of manifest.january) {
      const r = importStatement(h, { text: read(st.file), fileName: st.file.split("/").pop()!, accountId: st.accountId, now: NOW });
      h = r.household;
      verified.push(...r.summary.verifiedIds);
      zombies.push(...r.summary.zombieIds);
    }
    for (const [key, status] of Object.entries(expectedJan.statuses)) expect([key, byKey(h, key).status]).toEqual([key, status]);
    for (const [key, owner] of Object.entries(expectedJan.owners)) expect(byKey(h, key).ownerId).toBe(owner);
    for (const key of expectedJan.avoided) expect(byKey(h, key).avoided).toBe(true);
    expect(totals(h).clawedBackYearlyCents).toBe(expectedJan.clawedBackYearlyCents);
    expect(zombies).toEqual([byKey(h, "sam-card|hulu").id]);
    expect(verified.sort()).toEqual(
      ["maya-checking|youtube-premium", "maya-checking|hellofresh", "null|disney-plus"].map((k) => byKey(h, k).id).sort(),
    );
    // Every override is in the audit trail as such.
    const overridden = h.subscriptions.flatMap((s) => s.history).filter((e) => e.via === "demo-override");
    expect(overridden.length).toBeGreaterThanOrEqual(9);
  });
});

describe("held-out household (never tuned against)", () => {
  const dir = path.resolve(__dirname, "fixtures/heldout");
  const want = JSON.parse(fs.readFileSync(path.join(dir, "expected.json"), "utf8"));
  let h = createHousehold({ settings: { demoMode: true, demoToday: "2026-12-01" } });
  h = setupHousehold(h, {
    members: [
      { id: "kofi", name: "Kofi", role: "adult" },
      { id: "ines", name: "Ines", role: "adult" },
      { id: "ada", name: "Ada", role: "teen" },
    ],
    accounts: [
      { id: "joint", label: "Joint account", ownerId: "kofi", shared: true },
      { id: "ines-card", label: "Ines's card", ownerId: "ines", shared: false },
    ],
  });
  for (const [file, accountId] of [["joint.csv", "joint"], ["ines-card.tsv", "ines-card"]] as const) {
    const r = importStatement(h, { text: fs.readFileSync(path.join(dir, file), "utf8"), fileName: file, accountId, now: NOW });
    expect(r.summary.ok).toBe(true);
    h = r.household;
  }

  it("finds what a person would find", () => {
    const sorted = [...want.subscriptions].sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
    expect(strip(projection(h))).toEqual(sorted);
  });

  it("read the day-first dates, decimal commas and parenthesised credits", () => {
    const joint = h.accounts.find((a) => a.id === "joint")!;
    expect(joint.profile).toMatchObject({ delimiter: ";", dayFirst: true, debitSign: "negative" });
    const card = h.accounts.find((a) => a.id === "ines-card")!;
    expect(card.profile).toMatchObject({ delimiter: "\t", debitSign: "positive" });
    const rent = h.transactions.find((t) => t.descriptorRaw.startsWith("RENT"))!;
    expect(rent.amountCents).toBe(195000);
    const refund = h.transactions.find((t) => t.descriptorRaw === "LYFT RIDE REFUND")!;
    expect(refund.amountCents).toBe(-1500);
  });
});
