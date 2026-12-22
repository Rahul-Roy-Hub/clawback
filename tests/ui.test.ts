import { describe, expect, it } from "vitest";
import type { SubView } from "../src/ui/api.js";
import { actionsFor, applyFilters, DEFAULT_FILTERS, needsYou, nextDate, statusInfo, timelineEvents } from "../src/ui/model.js";
import { LocalClawback, STORY, type ChatEntry } from "../src/web/local-api.js";

const TODAY = "2026-12-19";

function sub(over: Partial<SubView> & Pick<SubView, "id" | "name">): SubView {
  return {
    accountId: "maya-checking",
    accountLabel: "Maya's checking",
    kind: "recurring",
    cadence: "monthly",
    amountCents: 1000,
    monthlyCents: 1000,
    status: "active",
    ownerId: "maya",
    ownerName: "Maya",
    flags: [],
    lastCharge: "2026-12-01",
    nextExpected: "2027-01-01",
    trialEnd: null,
    cancelBy: null,
    daysToCancelBy: null,
    claimedBy: null,
    proofOn: null,
    verifiedOn: null,
    avoided: false,
    confidence: "high",
    nameSource: "dictionary",
    ...over,
  } as SubView;
}

describe("statusInfo", () => {
  it("counts down a trial and turns serious in the last two days", () => {
    expect(statusInfo(sub({ id: "a", name: "A", status: "trial", daysToCancelBy: 5 }), null)).toMatchObject({ label: "Trial · 5 days left", tone: "warn" });
    expect(statusInfo(sub({ id: "a", name: "A", status: "trial", daysToCancelBy: 1 }), null)).toMatchObject({ label: "Trial · 1 day left", tone: "serious" });
    expect(statusInfo(sub({ id: "a", name: "A", status: "trial", daysToCancelBy: 0 }), null).label).toBe("Trial · cancel today");
  });

  it("names an avoided trial differently from a verified cancellation", () => {
    expect(statusInfo(sub({ id: "a", name: "A", status: "cancelled_verified", avoided: true }), null).label).toBe("Trial avoided");
    expect(statusInfo(sub({ id: "a", name: "A", status: "cancelled_verified" }), null).label).toBe("Verified cancelled");
  });

  it("gives every status an icon and a label, never color alone", () => {
    const statuses: SubView["status"][] = ["active", "trial", "decide", "cancel_claimed", "cancelled_unverified", "cancelled_verified", "kept", "zombie", "maybe_stopped", "ended"];
    for (const status of statuses) {
      const info = statusInfo(sub({ id: "a", name: "A", status }), null);
      expect(info.label.length).toBeGreaterThan(0);
      expect(info.icon.length).toBeGreaterThan(0);
    }
  });
});

describe("timelineEvents", () => {
  const overview = {
    today: TODAY,
    subscriptions: [
      sub({ id: "renews", name: "Renews", nextExpected: "2026-12-22" }),
      sub({ id: "past", name: "Past", nextExpected: "2026-12-10" }),
      sub({ id: "far", name: "Far", nextExpected: "2027-02-01" }),
      sub({ id: "trial", name: "Trial", status: "trial", kind: "trial", cancelBy: "2026-12-25", nextExpected: "2026-12-26" }),
      sub({ id: "proof", name: "Proof", status: "cancelled_unverified", proofOn: "2027-01-15", nextExpected: "2027-01-12" }),
      sub({ id: "done", name: "Done", status: "cancelled_verified", nextExpected: "2026-12-20" }),
    ],
  };

  it("keeps only the next 30 days, one kind of date per status", () => {
    const events = timelineEvents(overview, 30);
    expect(events.map((e) => [e.kind, e.subId, e.offset])).toEqual([
      ["renewal", "renews", 3],
      ["cancel_by", "trial", 6],
      ["proof", "proof", 27],
    ]);
  });
});

describe("applyFilters", () => {
  const list = [
    sub({ id: "big", name: "Big", monthlyCents: 5000, nextExpected: "2027-01-09" }),
    sub({ id: "small", name: "Small", monthlyCents: 500, ownerId: null, nextExpected: "2026-12-21" }),
    sub({ id: "gone", name: "Gone", monthlyCents: 9000, status: "cancelled_verified" }),
    sub({ id: "ended", name: "Ended", status: "ended" }),
  ];

  it("sorts by cost with closed items last and hides ended ones by default", () => {
    expect(applyFilters(list, DEFAULT_FILTERS).map((s) => s.id)).toEqual(["big", "small", "gone"]);
  });

  it("filters by owner and by what needs the family", () => {
    expect(applyFilters(list, { ...DEFAULT_FILTERS, owner: "none" }).map((s) => s.id)).toEqual(["small"]);
    expect(applyFilters(list, { ...DEFAULT_FILTERS, status: "needs_you" }).map((s) => s.id)).toEqual(["small"]);
    expect(list.filter(needsYou).map((s) => s.id)).toEqual(["small"]);
  });

  it("sorts by the next date worth knowing", () => {
    expect(applyFilters(list, { ...DEFAULT_FILTERS, sort: "next" }).map((s) => s.id)).toEqual(["small", "big", "gone"]);
    expect(nextDate(list[2]!)).toBeNull();
  });
});

describe("actionsFor", () => {
  it("offers what each state allows", () => {
    expect(actionsFor(sub({ id: "a", name: "A", status: "cancelled_verified" }))).toEqual([]);
    expect(actionsFor(sub({ id: "a", name: "A", status: "cancel_claimed" })).map((a) => a.action)).toEqual(["done", "keep"]);
    expect(actionsFor(sub({ id: "a", name: "A", status: "decide", flags: ["came_back"] })).map((a) => a.action)).toEqual(["cancel", "keep", "done", "resub"]);
    expect(actionsFor(sub({ id: "a", name: "A", status: "kept" })).map((a) => a.action)).toEqual(["cancel", "done"]);
    expect(actionsFor(sub({ id: "a", name: "A", status: "decide" }))[0]).toMatchObject({ action: "cancel", needsAssignee: true });
  });
});

// ------------------------------------------------- the web demo's backend

function buttons(entry: ChatEntry | undefined): { label: string; value: string }[] {
  if (!entry || entry.kind !== "bot") return [];
  return entry.message.presentation.blocks.flatMap((b) => (b.type === "buttons" ? b.buttons.map((x) => ({ label: x.label, value: x.action.value })) : []));
}

function findButton(api: LocalClawback, label: string): { entryId: number; value: string } {
  for (const e of [...api.chat].reverse()) {
    const b = buttons(e).find((x) => x.label === label);
    if (b) return { entryId: e.id, value: b.value };
  }
  throw new Error(`No "${label}" button in the chat`);
}

describe("web demo backend", () => {
  it("plays the whole story: trial logged, cancelled in the chat, proven by January's statement", async () => {
    const api = new LocalClawback();
    for (let i = 0; i < 4; i++) await api.playNext();

    // Sam claims and then finishes the Disney+ cancellation from the chat.
    await api.invoke("demo", { action: "act_as", memberId: "sam" });
    const claim = findButton(api, "I'll cancel it");
    await api.tap(claim.entryId, claim.value);
    const edited = api.chat.find((e) => e.id === claim.entryId);
    expect(edited).toMatchObject({ kind: "bot", edited: true, answeredBy: "Sam" });
    const done = findButton(api, "Done, I cancelled it");
    await api.tap(done.entryId, done.value);

    await api.playNext(); // Dec 24
    await api.playNext(); // Jan 6 + January statements
    expect(api.storyStep).toBe(STORY.length);

    const o = await api.invoke("overview", {});
    expect(o.today).toBe("2027-01-06");
    const disney = o.clawedBack.find((c) => c.name === "Disney+");
    expect(disney).toMatchObject({ avoided: true, yearlyCents: 1399 * 12 });
    const text = api.chat.map((e) => (e.kind === "bot" ? e.message.text : e.kind === "note" || e.kind === "agent" || e.kind === "person" ? e.text : "")).join("\n");
    expect(text).toContain("$13.99");
    expect(text).not.toMatch(/at 13\.99/u);
  });

  it("posts dashboard decisions to the family chat, marked as from the dashboard", async () => {
    const api = new LocalClawback();
    await api.invoke("demo", { action: "load" });
    const o = await api.invoke("overview", {});
    const spotify = o.subscriptions.find((s) => s.name === "Spotify")!;
    const r = await api.invoke("decide", { subId: spotify.id, action: "cancel", assignee: "maya", asMember: "maya" });
    expect(r.note).toContain("Maya");
    const last = api.chat[api.chat.length - 1];
    expect(last?.kind).toBe("bot");
    expect(last && last.kind === "bot" ? last.message.text : "").toMatch(/dashboard/iu);
  });
});
