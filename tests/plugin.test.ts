import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import plugin from "../src/index.js";
import { MAX_CALLBACK_BYTES } from "../src/engine/digest.js";
import { TOOL_NAMES } from "../src/plugin/contract.js";
import { toTelegram, BUTTONS_PER_ROW } from "../src/plugin/telegram.js";

// Registers the plugin through OpenClaw's real feature-plugin wrapper against a
// recording fake of the plugin API, then drives it the way OpenClaw would.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(readFileSync(path.join(root, "openclaw.plugin.json"), "utf8")) as { contracts: { tools: string[] } };
const stateDir = mkdtempSync(path.join(os.tmpdir(), "clawback-test-"));
afterAll(() => rmSync(stateDir, { recursive: true, force: true }));

type AnyFn = (...args: any[]) => any;

function fakeApi(pluginConfig: Record<string, unknown> = { demoMode: true }) {
  const stores = new Map<string, Map<string, unknown>>();
  const sent: { argv: string[]; presentation: any }[] = [];
  const reg = {
    tools: new Map<string, AnyFn>(),
    actions: new Map<string, AnyFn>(),
    commands: new Map<string, AnyFn>(),
    services: [] as { id: string; start: AnyFn; stop?: AnyFn }[],
    interactive: [] as { channel: string; namespace: string; handler: AnyFn }[],
  };
  const api: any = {
    id: "clawback",
    name: "ClawBack",
    registrationMode: "full",
    rootDir: root,
    pluginConfig,
    config: {},
    logger: { info() {}, warn() {}, error() {}, debug() {} },
    runtime: {
      state: {
        resolveStateDir: () => stateDir,
        openKeyedStoreV2: ({ namespace }: { namespace: string }) => {
          const m = stores.get(namespace) ?? new Map<string, unknown>();
          stores.set(namespace, m);
          return {
            lookup: async (k: string) => structuredClone(m.get(k)),
            register: async (k: string, v: unknown) => {
              // The real store keeps bounded JSON; a round trip catches anything else.
              m.set(k, JSON.parse(JSON.stringify(v)));
            },
            delete: async (k: string) => m.delete(k),
          };
        },
      },
      system: {
        runCommandWithTimeout: async (argv: string[]) => {
          const i = argv.indexOf("--presentation");
          sent.push({ argv, presentation: JSON.parse(argv[i + 1]!) });
          return { code: 0, stdout: "", stderr: "", signal: null, killed: false };
        },
      },
    },
    session: { controls: { registerSessionAction: (a: { id: string; handler: AnyFn }) => reg.actions.set(a.id, a.handler) } },
    registerTool: (factory: AnyFn, opts: { name: string }) => reg.tools.set(opts.name, factory),
    registerCommand: (c: { name: string; handler: AnyFn }) => reg.commands.set(c.name, c.handler),
    registerService: (s: { id: string; start: AnyFn; stop?: AnyFn }) => reg.services.push(s),
    registerInteractiveHandler: (h: { channel: string; namespace: string; handler: AnyFn }) => reg.interactive.push(h),
  };
  (plugin as any).register(api);
  return { api, reg, sent, stores };
}

const GROUP = "-1001234567890";
const toolCtx = (senderId?: string) => ({
  messageChannel: "telegram",
  deliveryContext: { channel: "telegram", to: GROUP },
  sessionKey: "agent:main:telegram:group:-1001234567890",
  ...(senderId ? { requesterSenderId: senderId } : {}),
});

async function callTool(reg: ReturnType<typeof fakeApi>["reg"], name: string, params: unknown, senderId?: string) {
  const tool = reg.tools.get(name)!(toolCtx(senderId));
  const r = await tool.execute("call-1", params, undefined, undefined);
  return r.details ?? JSON.parse(r.content[0].text);
}

async function page(reg: ReturnType<typeof fakeApi>["reg"], id: string, payload: unknown) {
  return reg.actions.get(id)!({ payload });
}

function tapContext(data: string, senderId: string) {
  const edits: any[] = [];
  const replies: any[] = [];
  const [namespace, ...rest] = data.split(":");
  return {
    edits,
    replies,
    ctx: {
      channel: "telegram",
      senderId,
      conversationId: GROUP,
      isGroup: true,
      callback: { data, namespace, payload: rest.join(":"), chatId: GROUP, messageId: 42 },
      respond: {
        editMessage: async (p: any) => void edits.push(p),
        reply: async (p: any) => void replies.push(p),
        editButtons: async () => {},
        clearButtons: async () => {},
        deleteMessage: async () => {},
      },
    },
  };
}

function findButton(sent: { presentation: any }[], textPart: string, label: string): string {
  for (const s of [...sent].reverse()) {
    const blocks = s.presentation.blocks as any[];
    if (!blocks.some((b) => b.type === "text" && String(b.text).includes(textPart))) continue;
    for (const b of blocks) {
      if (b.type !== "buttons") continue;
      const hit = b.buttons.find((x: any) => x.label === label);
      if (hit) return hit.action.value;
    }
  }
  throw new Error(`no ${label} button near "${textPart}"`);
}

describe("ClawBack plugin registration", () => {
  it("registers exactly the tools the manifest declares", () => {
    const { reg } = fakeApi();
    expect([...reg.tools.keys()].sort()).toEqual([...manifest.contracts.tools].sort());
    expect([...TOOL_NAMES].sort()).toEqual([...manifest.contracts.tools].sort());
  });

  it("exposes page operations, the button handler and the schedule", () => {
    const { reg } = fakeApi();
    for (const id of ["overview", "details", "decide", "set_owner", "upload_statement", "status", "demo"]) expect(reg.actions.has(id)).toBe(true);
    expect(reg.interactive).toEqual([expect.objectContaining({ channel: "telegram", namespace: "cb" })]);
    expect(reg.services.map((s) => s.id)).toContain("clawback-schedule");
  });

  it("keeps demo commands out unless demo mode is on", () => {
    expect([...fakeApi({}).reg.commands.keys()]).toEqual([]);
    expect([...fakeApi().reg.commands.keys()].sort()).toEqual(["as", "clawback_demo", "demo_day"]);
  });
});

describe("ClawBack plugin in a family group", () => {
  let env: ReturnType<typeof fakeApi>;
  beforeEach(() => {
    env = fakeApi();
  });

  it("sets up from the group, imports by reference and posts cards with buttons", async () => {
    const setup = await callTool(env.reg, "clawback_setup", {
      members: [{ name: "Maya" }, { name: "Sam" }, { name: "Leo", role: "teen" }],
      accounts: [
        { label: "Maya's checking", owner: "Maya", shared: true, id: "maya-checking" },
        { label: "Sam's card", owner: "sam", id: "sam-card" },
      ],
    });
    expect(setup.household.chat).toMatchObject({ channel: "telegram", target: GROUP });
    expect(setup.household.members.map((m: any) => m.id)).toEqual(["maya", "sam", "leo"]);

    // A file the agent can't reach is refused with a plain next step, not read.
    const outside = path.join(os.tmpdir(), "elsewhere.csv");
    writeFileSync(outside, "Date,Description,Amount\n");
    await expect(callTool(env.reg, "clawback_import_statement", { file: outside, accountId: "sam-card" })).rejects.toThrow(/only reads statements/u);

    // The same file inside OpenClaw's folders is fine.
    const inbound = path.join(stateDir, "media", "inbound");
    (await import("node:fs")).mkdirSync(inbound, { recursive: true });
    writeFileSync(path.join(inbound, "abc123.csv"), readFileSync(path.join(root, "demo/statements/maya-checking-2026-09-to-12.csv")));
    const r = await callTool(env.reg, "clawback_import_statement", { file: "media://inbound/abc123", accountId: "maya-checking" });
    expect(r).toMatchObject({ ok: true, account: "Maya's checking" });
    expect(r.delivery.posted).toBeGreaterThan(1);
    expect(r.note).toMatch(/posted/u);
    for (const s of env.sent) {
      expect(s.argv).toEqual(expect.arrayContaining(["message", "send", "--channel", "telegram", "--target", GROUP]));
      for (const b of s.presentation.blocks) if (b.type === "buttons") for (const x of b.buttons) expect(new TextEncoder().encode(x.action.value).length).toBeLessThanOrEqual(MAX_CALLBACK_BYTES);
    }
  });

  it("handles a tap deterministically and edits the tapped message", async () => {
    await env.reg.commands.get("clawback_demo")!({ channel: "telegram", to: GROUP, args: "setup" });
    await callTool(env.reg, "clawback_import_statement", { file: "demo:statements/maya-checking-2026-09-to-12.csv", accountId: "maya-checking" });
    const value = findButton(env.sent, "Xbox", "Leo");
    const handler = env.reg.interactive[0]!.handler;

    // Nobody is linked yet: ClawBack asks who is tapping instead of guessing.
    const first = tapContext(value, "7001");
    await handler(first.ctx);
    expect(first.edits).toEqual([]);
    expect(first.replies[0].text).toMatch(/who you are/u);
    const leo = first.replies[0].buttons.flat().find((b: any) => b.text === "Leo").callback_data;
    const link = tapContext(leo, "7001");
    await handler(link.ctx);
    expect(link.edits[0].text).toMatch(/Thanks, Leo/u);

    const again = tapContext(value, "7001");
    expect(await handler(again.ctx)).toEqual({ handled: true });
    expect(again.edits[0].text).toMatch(/Xbox Game Pass is Leo's/u);
    expect(again.edits[0].buttons).toEqual([]);

    const overview = await page(env.reg, "overview", {});
    expect(overview.ok).toBe(true);
    expect(overview.result.subscriptions.find((s: any) => s.name === "Xbox Game Pass").ownerName).toBe("Leo");
  });

  it("logs a forwarded trial receipt with the person's words and refuses invented values", async () => {
    await env.reg.commands.get("clawback_demo")!({ channel: "telegram", to: GROUP, args: "setup" });
    await env.reg.commands.get("as")!({ channel: "telegram", args: "Sam" });
    const receipt = readFileSync(path.join(root, "demo/receipts/disney-plus-trial.txt"), "utf8");
    const ok = await callTool(env.reg, "clawback_log_trial", { service: "Disney+", start: "December 19, 2026", length: "7-day", price: "$13.99/month", receiptText: receipt });
    expect(ok.cancelBy).toBe("2026-12-25");
    expect(ok.note).toMatch(/Cancel by Fri Dec 25/u);
    await expect(callTool(env.reg, "clawback_log_trial", { service: "Disney+", start: "December 19, 2026", length: "7-day", price: "$9.99/month", receiptText: receipt })).rejects.toThrow(
      /word for word/u,
    );
  });

  it("rejects tool input that breaks the contract before any work is done", async () => {
    await expect(callTool(env.reg, "clawback_decide", { subId: "x", action: "keep" })).rejects.toThrow(/schema/u);
    await expect(callTool(env.reg, "clawback_decide", { subId: "abcde", action: "refund" })).rejects.toThrow(/schema/u);
  });

  it("returns page errors as messages the page can show", async () => {
    const r = await page(env.reg, "overview", {});
    expect(r).toMatchObject({ ok: false, code: "OPERATION_FAILED" });
    expect(r.error).toMatch(/isn't set up yet/u);
  });

  it("drives the demo clock from the page and posts the alarm", async () => {
    await env.reg.commands.get("clawback_demo")!({ channel: "telegram", to: GROUP, args: "load" });
    await callTool(env.reg, "clawback_log_trial", { service: "Disney+", start: "today", length: "7 days", member: "Sam" });
    const n = env.sent.length;
    const r = await page(env.reg, "demo", { action: "today", day: "2026-12-24" });
    expect(r.ok).toBe(true);
    const alarm = env.sent.slice(n).find((s) => JSON.stringify(s.presentation).includes("Disney+ trial"));
    expect(alarm).toBeDefined();
    const status = await page(env.reg, "status", {});
    expect(status.result).toMatchObject({ ready: true, demoAvailable: true, household: { today: "2026-12-24" } });
  });
});

describe("Telegram rendering", () => {
  it("keeps rows short and drops nothing", () => {
    const m = {
      text: "",
      subIds: [],
      presentation: {
        title: "T",
        blocks: [
          { type: "text" as const, text: "a" },
          { type: "buttons" as const, buttons: ["1", "2", "3", "4"].map((l) => ({ label: l, action: { type: "callback" as const, value: `cb:own:abcde:${l}` } })) },
          { type: "context" as const, text: "b" },
        ],
      },
    };
    const t = toTelegram(m);
    expect(t.text).toBe("T\na\nb");
    expect(t.buttons.map((r) => r.length)).toEqual([BUTTONS_PER_ROW, 1]);
    expect(t.buttons.flat().map((b) => b.text)).toEqual(["1", "2", "3", "4"]);
  });
});
