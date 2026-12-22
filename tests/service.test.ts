import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { ChatMessage } from "../src/engine/digest.js";
import { MAX_CALLBACK_BYTES } from "../src/engine/digest.js";
import type { Household } from "../src/engine/types.js";
import type { SampleManifest } from "../src/demo.js";
import { ClawbackService, type ChatTarget, type HouseholdStore } from "../src/plugin/service.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const demoDir = path.join(here, "..", "demo");
const read = (rel: string) => readFileSync(path.join(demoDir, rel), "utf8");
const manifest = JSON.parse(read("household.json")) as SampleManifest;
const NOW = new Date("2026-12-19T17:00:00Z");
const CHAT: ChatTarget = { channel: "telegram", target: "-1001234567890" };

class MemoryStore implements HouseholdStore {
  value: Household | null = null;
  saves = 0;
  async load() {
    return this.value ? structuredClone(this.value) : null;
  }
  async save(h: Household) {
    this.value = structuredClone(h);
    this.saves += 1;
  }
  async clear() {
    this.value = null;
  }
}

function setup() {
  const store = new MemoryStore();
  const sent: ChatMessage[] = [];
  const service = new ClawbackService({
    store,
    sender: { send: async (_t, m) => void sent.push(m) },
    readStatement: async (ref) => {
      const rel = ref.replace(/^demo:/u, "");
      return { text: read(rel), fileName: rel.split("/").pop()! };
    },
    demo: { manifest, readFile: read },
    now: () => NOW,
  });
  return { store, sent, service };
}

/** Finds the callback value of a button by its label in a message about one item. */
function button(messages: ChatMessage[], subId: string, label: string): string {
  for (const m of [...messages].reverse()) {
    if (!m.subIds.includes(subId)) continue;
    for (const b of m.presentation.blocks) {
      if (b.type !== "buttons") continue;
      const hit = b.buttons.find((x) => x.label === label);
      if (hit) return hit.action.value;
    }
  }
  throw new Error(`no "${label}" button for ${subId}`);
}

describe("ClawBack service", () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
  });

  it("refuses to work before setup, with a plain next step", async () => {
    await expect(ctx.service.overview()).rejects.toThrow(/isn't set up yet/u);
  });

  it("runs the demo story through chat taps, from import to January verification", async () => {
    const { service, sent, store } = ctx;
    await service.demo({ action: "setup", chat: CHAT });
    await service.demo({ action: "act_as", memberId: "maya" });

    // 2. Import: statements are read by reference; every message comes from code.
    for (const st of manifest.statements) {
      const r = await service.importStatement({ ref: `demo:${st.file}`, accountId: st.accountId });
      expect(r.summary.ok).toBe(true);
    }
    const overview = await service.overview();
    expect(overview.totals.foundCount).toBe(13);
    expect(overview.totals.needOwner).toBe(5);
    expect(sent.length).toBeGreaterThan(5);
    for (const m of sent) {
      for (const b of m.presentation.blocks) {
        if (b.type !== "buttons") continue;
        for (const x of b.buttons) expect(new TextEncoder().encode(x.action.value).length).toBeLessThanOrEqual(MAX_CALLBACK_BYTES);
      }
    }

    const byName = (name: string, account?: string) => {
      const s = store.value!.subscriptions.find((x) => x.displayName === name && (account === undefined || x.accountId === account));
      if (!s) throw new Error(`missing ${name}`);
      return s.id;
    };

    // 3. Leo taps "Leo" on Xbox.
    await service.demo({ action: "act_as", memberId: "leo" });
    const xbox = byName("Xbox Game Pass");
    const own = await service.handleCallback({ value: button(sent, xbox, "Leo") });
    expect(own.edit?.text).toContain("Leo");
    expect(store.value!.subscriptions.find((s) => s.id === xbox)!.ownerId).toBe("leo");

    // Maya cancels her YouTube duplicate, then says it's done.
    await service.demo({ action: "act_as", memberId: "maya" });
    const yt = byName("YouTube Premium", "maya-checking");
    const cancelYt = button(sent, yt, "Cancel Maya's");
    const r1 = await service.handleCallback({ value: cancelYt });
    expect(r1.edit?.text).toMatch(/Maya/u);
    const done = button([r1.edit!], yt, "Done, I cancelled it");
    await service.handleCallback({ value: done });
    expect(store.value!.subscriptions.find((s) => s.id === yt)!.status).toBe("cancelled_unverified");

    // Sam cancels Hulu, which came back.
    await service.demo({ action: "act_as", memberId: "sam" });
    const hulu = byName("Hulu");
    const r2 = await service.handleCallback({ value: button(sent, hulu, "Cancel it") });
    await service.handleCallback({ value: button([r2.edit!], hulu, "Done, I cancelled it") });

    // Maya cancels the meal kit through the agent tool (a message, not a tap).
    const meal = byName("HelloFresh");
    await service.decide({ subId: meal, action: "cancel", caller: { via: "chat", memberId: "maya" } });
    await service.decide({ subId: meal, action: "done", caller: { via: "chat", memberId: "maya" } });

    // 4. Trial from the forwarded receipt.
    const trial = await service.logTrial({
      service: "Disney+",
      start: "December 19, 2026",
      length: "7-day",
      price: "$13.99/month",
      memberId: "sam",
      sourceText: read("receipts/disney-plus-trial.txt"),
      caller: { via: "chat" },
    });
    expect(trial.cancelBy).toBe("2026-12-25");
    expect(trial.delivery.posted).toBe(2);

    // 5. The demo clock moves to Thu Dec 24: the alarm arrives; Leo claims it, then it's done.
    const before = sent.length;
    const day = await service.demo({ action: "today", day: "2026-12-24" });
    expect(day.delivery.posted).toBeGreaterThan(0);
    const alarm = sent.slice(before).find((m) => m.subIds.includes(trial.subId));
    expect(alarm?.text).toMatch(/Disney\+/u);
    await service.demo({ action: "act_as", memberId: "leo" });
    const claim = await service.handleCallback({ value: button([alarm!], trial.subId, "I'll cancel it") });
    await service.handleCallback({ value: button([claim.edit!], trial.subId, "Done, I cancelled it") });

    // 7. Wed Jan 6 with the January statements: three verified, Hulu is a zombie.
    await service.demo({ action: "today", day: "2027-01-06" });
    const jan = await service.demo({ action: "january" });
    expect(jan.delivery.messages.join("\n")).toMatch(/Hulu/u);
    // Every cancellation is already decided, so January asks nothing about them again.
    expect(jan.delivery.messages.join("\n")).toMatch(/Confirmed: no HelloFresh charge/u);
    expect(jan.delivery.messages.join("\n")).not.toMatch(/Did someone cancel it|need a decision/u);
    const final = await service.overview();
    expect(final.totals.clawedBackYearlyCents).toBe(282972);
    expect(store.value!.subscriptions.find((s) => s.id === hulu)!.status).toBe("zombie");
    const history = store.value!.subscriptions.flatMap((s) => s.history);
    expect(history.filter((e) => e.via === "demo-override").length).toBeGreaterThanOrEqual(6);
  });

  it("asks an unknown person who they are, then links their Telegram id", async () => {
    const { service, sent, store } = ctx;
    await service.demo({ action: "setup", chat: CHAT });
    await service.importStatement({ ref: "demo:statements/maya-checking-2026-09-to-12.csv", accountId: "maya-checking" });
    const xbox = store.value!.subscriptions.find((s) => s.displayName === "Xbox Game Pass")!.id;
    const tap = button(sent, xbox, "Leo");

    const first = await service.handleCallback({ value: tap, telegramUserId: "555" });
    expect(first.edit).toBeUndefined();
    expect(first.followUps[0]!.text).toMatch(/who you are/u);
    const leoButton = button(first.followUps, xbox, "Leo");
    const linked = await service.handleCallback({ value: leoButton, telegramUserId: "555" });
    expect(linked.edit?.text).toMatch(/Thanks, Leo/u);
    expect(store.value!.members.find((m) => m.id === "leo")!.telegramUserId).toBe("555");

    const again = await service.handleCallback({ value: tap, telegramUserId: "555" });
    expect(again.edit?.text).toContain("Leo");
    const entry = store.value!.subscriptions.find((s) => s.id === xbox)!.history.at(-1)!;
    expect(entry).toMatchObject({ byMemberId: "leo", via: "chat" });

    // Someone else can't take over Leo's link.
    const steal = await service.handleCallback({ value: leoButton, telegramUserId: "999" });
    expect(steal.followUps[0]!.text).toMatch(/already linked/u);
  });

  it("answers a stale or repeated tap with a short note instead of failing", async () => {
    const { service, sent, store } = ctx;
    await service.demo({ action: "setup", chat: CHAT });
    await service.demo({ action: "act_as", memberId: "sam" });
    await service.importStatement({ ref: "demo:statements/sam-card-2025-01-to-2026-12.csv", accountId: "sam-card" });
    const hulu = store.value!.subscriptions.find((s) => s.displayName === "Hulu")!.id;
    const r = await service.handleCallback({ value: button(sent, hulu, "Cancel it") });
    const doneTap = button([r.edit!], hulu, "Done, I cancelled it");
    await service.handleCallback({ value: doneTap });
    const repeat = await service.handleCallback({ value: doneTap });
    expect(repeat.edit).toBeUndefined();
    expect(repeat.followUps.length).toBe(1);
    expect(await service.handleCallback({ value: "something-else:1" })).toEqual({ followUps: [] });
  });

  it("does not post anywhere before a chat is bound, but returns the text", async () => {
    const { service, sent } = ctx;
    await service.setup({
      members: [
        { id: "ana", name: "Ana", role: "adult" },
        { id: "ben", name: "Ben", role: "adult" },
      ],
      accounts: [{ id: "joint", label: "Joint", ownerId: "ana", shared: true }],
    });
    const r = await service.importStatement({ upload: { text: read("statements/maya-checking-2026-09-to-12.csv"), fileName: "joint.csv" } });
    expect(r.delivery.posted).toBe(0);
    expect(r.delivery.messages.length).toBeGreaterThan(0);
    expect(sent).toEqual([]);
  });

  it("asks which account when there are several and none was named", async () => {
    const { service } = ctx;
    await service.demo({ action: "setup" });
    await expect(service.importStatement({ ref: "demo:statements/sam-card-2025-01-to-2026-12.csv" })).rejects.toThrow(/Which account/u);
  });

  it("keeps page actions to one dashboard line in the chat", async () => {
    const { service, sent, store } = ctx;
    await service.demo({ action: "load", chat: CHAT });
    const spotify = store.value!.subscriptions.find((s) => s.displayName === "Spotify")!.id;
    const n = sent.length;
    const r = await service.decide({ subId: spotify, action: "keep", caller: { via: "page", memberId: "sam" } });
    expect(r.delivery.posted).toBe(1);
    expect(sent[n]!.text).toMatch(/From the dashboard/u);
    const d = await service.details({ subId: spotify });
    expect(d.evidence.length).toBeGreaterThan(3);
    expect(d.history.at(-1)).toMatchObject({ byMemberId: "sam", via: "page" });
  });

  it("serialises concurrent taps so none is lost", async () => {
    const { service, store } = ctx;
    await service.demo({ action: "load", chat: CHAT });
    await service.demo({ action: "act_as", memberId: "maya" });
    const ids = store.value!.subscriptions.filter((s) => s.ownerId === null).map((s) => s.id);
    expect(ids.length).toBeGreaterThan(2);
    await Promise.all(ids.map((id) => service.setOwner({ subId: id, ownerId: "maya", caller: { via: "chat" } })));
    for (const id of ids) expect(store.value!.subscriptions.find((s) => s.id === id)!.ownerId).toBe("maya");
  });

  it("runs the due check once per item per day", async () => {
    const { service } = ctx;
    await service.demo({ action: "load", chat: CHAT });
    await service.logTrial({ service: "Disney+", start: "today", length: "7 days", memberId: "sam", caller: { via: "chat" } });
    await service.demo({ action: "today", day: "2026-12-23" });
    const again = await service.due();
    expect(again.count).toBe(0);
  });
});
