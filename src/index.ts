import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineFeaturePlugin, type FeatureInvocationContext } from "openclaw/plugin-sdk/feature-plugin";
import { buildJsonPluginConfigSchema, definePluginEntry, type OpenClawPluginApi, type PluginCommandContext } from "openclaw/plugin-sdk/plugin-entry";
import { getToolPluginMetadata, toolPluginMetadataSymbol } from "openclaw/plugin-sdk/tool-plugin";
import { CALLBACK_NAMESPACE } from "./engine/digest.js";
import type { Household, IsoDate } from "./engine/types.js";
import type { SampleManifest } from "./demo.js";
import { contract } from "./plugin/contract.js";
import { readStatementRef } from "./plugin/files.js";
import { createOperations, type OperationContext, type OperationName, type OpInput, type OpOutput } from "./plugin/operations.js";
import { callbackFromParts, toTelegram, type TelegramButton } from "./plugin/telegram.js";
import {
  ClawbackService,
  type Caller,
  type ChatSender,
  type ChatTarget,
  type DemoAssets,
  type HouseholdStore,
} from "./plugin/service.js";

// ClawBack's OpenClaw wiring: storage, the family chat, statement files, the
// Telegram button handler, demo commands and the daily schedule.

interface ClawbackConfig {
  /** Bundles the fictional sample household and the demo controls. */
  demoMode?: boolean;
  /** How to run the OpenClaw CLI for posting, e.g. ["node", "C:/…/openclaw.mjs"]. */
  openclawCommand?: string[];
  /** Hour of day (household time zone) for alarms, and the check-in day and hour. */
  dueHour?: number;
  checkinWeekday?: string;
  checkinHour?: number;
}

const HOUR = { type: "integer", minimum: 0, maximum: 23 } as const;

/**
 * The settings OpenClaw accepts under `plugins.entries.clawback.config`.
 * `defineFeaturePlugin` gives a plugin no settings, so the entry at the end of
 * this file adds them; `openclaw plugins build` copies them into the manifest,
 * and OpenClaw checks the config against them.
 */
const CONFIG_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    demoMode: { type: "boolean", default: false, description: "Bundle the fictional sample household and the demo commands. The daily schedule is off in demo mode." },
    dueHour: { ...HOUR, default: 9, description: "Hour of the daily run (alarms, reminders, verification), in the household's time zone." },
    checkinWeekday: { type: "string", enum: ["sun", "mon", "tue", "wed", "thu", "fri", "sat"], default: "sun", description: "Day of the weekly round-up." },
    checkinHour: { ...HOUR, default: 18, description: "Hour of the weekly round-up." },
    openclawCommand: {
      type: "array",
      items: { type: "string", minLength: 1 },
      minItems: 1,
      description: "How ClawBack runs the OpenClaw CLI to post messages, for unusual installs. Detected when unset.",
    },
  },
} as const;

/** The parts of OpenClaw's Telegram callback context that ClawBack uses. */
interface TelegramCallbackContext {
  senderId?: string;
  conversationId: string;
  callback: { data: string; namespace: string; payload: string; chatId: string; messageId: number };
  respond: {
    reply: (p: { text: string; buttons?: TelegramButton[][] }) => Promise<void>;
    editMessage: (p: { text: string; buttons?: TelegramButton[][] }) => Promise<void>;
  };
}

const STORE_KEY = "main";

function pluginRoot(api: OpenClawPluginApi): string {
  return api.rootDir ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
}

function loadDemo(root: string): DemoAssets | undefined {
  const dir = path.join(root, "demo");
  const manifestFile = path.join(dir, "household.json");
  if (!existsSync(manifestFile)) return undefined;
  const manifest = JSON.parse(readFileSync(manifestFile, "utf8")) as SampleManifest;
  return { manifest, readFile: (rel) => readFileSync(path.join(dir, rel), "utf8") };
}

function createStore(api: OpenClawPluginApi, onChange: (reason: string) => void): HouseholdStore {
  let store: ReturnType<typeof api.runtime.state.openKeyedStoreV2<Household>> | undefined;
  const open = () => (store ??= api.runtime.state.openKeyedStoreV2<Household>({ namespace: "household", retention: "retained" }));
  return {
    load: async () => (await open().lookup(STORE_KEY)) ?? null,
    save: async (h) => {
      await open().register(STORE_KEY, h);
      onChange("saved");
    },
    clear: async () => {
      await open().delete(STORE_KEY);
      onChange("reset");
    },
  };
}

/** The command that runs the OpenClaw CLI from inside the Gateway, without a shell. */
function openclawArgv(cfg: ClawbackConfig): string[] {
  if (cfg.openclawCommand?.length) return cfg.openclawCommand;
  const entry = process.argv[1];
  if (entry && /openclaw(\.m?js)?$/iu.test(path.basename(entry))) return [process.execPath, entry];
  return [process.platform === "win32" ? "openclaw.cmd" : "openclaw"];
}

/** Posts with `openclaw message send --presentation`, so Telegram gets real buttons. */
function createSender(api: OpenClawPluginApi, cfg: ClawbackConfig): ChatSender {
  const base = openclawArgv(cfg);
  return {
    async send(target, message) {
      const argv = [...base, "message", "send", "--channel", target.channel, "--target", target.target, "--presentation", JSON.stringify(message.presentation)];
      const r = await api.runtime.system.runCommandWithTimeout(argv, { timeoutMs: 45_000 });
      if (r.code !== 0) throw new Error((r.stderr || r.stdout || `exit ${String(r.code)}`).trim().slice(0, 400));
    },
  };
}

function chatFromTool(ctx: FeatureInvocationContext): ChatTarget | undefined {
  if (ctx.source === "tool") {
    const channel = ctx.tool.deliveryContext?.channel ?? ctx.tool.messageChannel;
    const target = ctx.tool.deliveryContext?.to ?? ctx.tool.nativeChannelId;
    if (channel && target) return { channel, target, ...(ctx.tool.sessionKey ? { sessionKey: ctx.tool.sessionKey } : {}) };
  }
  if (ctx.source === "command") return chatFromCommand(ctx.command);
  return undefined;
}

function chatFromCommand(cmd: PluginCommandContext): ChatTarget | undefined {
  const target = cmd.to ?? cmd.from;
  return target ? { channel: cmd.channel, target, ...(cmd.sessionKey ? { sessionKey: cmd.sessionKey } : {}) } : undefined;
}

function callerFrom(ctx: FeatureInvocationContext, asMember?: string | null): Caller {
  if (ctx.source === "session-action") return { via: "page", ...(asMember ? { memberId: asMember } : {}) };
  const channel = ctx.source === "tool" ? ctx.tool.messageChannel : ctx.command.channel;
  const sender = ctx.source === "tool" ? ctx.tool.requesterSenderId : ctx.command.senderId;
  return { via: "chat", ...(channel === "telegram" && sender ? { telegramUserId: sender } : {}) };
}




const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

function localClock(now: Date, timeZone: string): { date: IsoDate; hour: number; weekday: string } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23", weekday: "short" }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")), weekday: get("weekday").toLowerCase().slice(0, 3) };
}

const feature = defineFeaturePlugin({
  contract,
  name: "ClawBack",
  description: "Finds the subscriptions a household forgot about, asks whose they are, alarms before trials turn paid, and verifies every cancellation against the next statement.",
  setup(api, events) {
    const cfg = (api.pluginConfig ?? {}) as ClawbackConfig;
    const root = pluginRoot(api);
    const demo = cfg.demoMode ? loadDemo(root) : undefined;
    const emit = (reason: string) => {
      try {
        events.emit("changed", { reason });
      } catch {
        // Before the plugin service starts there is nobody to tell.
      }
    };
    const stateDir = api.runtime.state.resolveStateDir();
    const service = new ClawbackService({
      store: createStore(api, emit),
      sender: createSender(api, cfg),
      readStatement: async (ref) => {
        const workspace = api.config.agents?.defaults?.workspace;
        return readStatementRef(ref, {
          roots: [...(typeof workspace === "string" ? [workspace] : []), stateDir],
          mediaDirs: [path.join(stateDir, "media", "inbound"), path.join(stateDir, "media")],
          ...(demo ? { demoDir: path.join(root, "demo") } : {}),
        });
      },
      ...(demo ? { demo } : {}),
      log: (m) => api.logger.warn(m),
    });

    // ---------------------------------------------------------------- Telegram buttons
    api.registerInteractiveHandler({
      channel: "telegram",
      namespace: CALLBACK_NAMESPACE,
      handler: async (raw) => {
        const ctx = raw as TelegramCallbackContext;
        const value = callbackFromParts(ctx.callback.namespace, ctx.callback.payload, ctx.callback.data);
        const reply = await service.handleCallback({ value, ...(ctx.senderId ? { telegramUserId: ctx.senderId } : {}) });
        if (reply.edit) await ctx.respond.editMessage(toTelegram(reply.edit));
        for (const m of reply.followUps) await ctx.respond.reply(toTelegram(m));
        return { handled: true };
      },
    });

    // ---------------------------------------------------------------- demo commands
    if (demo) {
      api.registerCommand({
        name: "as",
        description: "Demo: count the next taps and messages as this family member (/as Leo, /as off).",
        acceptsArgs: true,
        handler: async (cmd) => {
          const arg = (cmd.args ?? "").trim();
          const memberId = !arg || /^(off|me|none)$/iu.test(arg) ? null : await service.memberIdFor(arg);
          return { text: (await service.demo({ action: "act_as", memberId })).note };
        },
      });
      api.registerCommand({
        name: "clawback_demo",
        description: "Demo: load the fictional Rivera household into this chat (setup, load or reset).",
        acceptsArgs: true,
        handler: async (cmd) => {
          const arg = (cmd.args ?? "setup").trim().toLowerCase();
          const action = arg === "load" ? "load" : arg === "reset" ? "reset" : "setup";
          const chat = chatFromCommand(cmd);
          const r = await service.demo({ action, ...(chat ? { chat } : {}) });
          return { text: r.note };
        },
      });
      api.registerCommand({
        name: "demo_day",
        description: "Demo: move the demo clock (/demo_day 2026-12-24, /demo_day next) and post what's due.",
        acceptsArgs: true,
        handler: async (cmd) => {
          const arg = (cmd.args ?? "next").trim().toLowerCase();
          const r = arg === "next" || !arg ? await service.demo({ action: "next_day" }) : await service.demo({ action: "today", day: arg });
          return { text: r.note };
        },
      });
    }

    // ---------------------------------------------------------------- daily schedule
    // Alarms once a day and the weekly check-in, in the household's time zone.
    // Demo mode keeps its own clock, so nothing fires on its own there.
    let timer: ReturnType<typeof setInterval> | undefined;
    let marks: ReturnType<typeof api.runtime.state.openKeyedStoreV2<{ due?: IsoDate; checkin?: IsoDate }>> | undefined;
    const tick = async () => {
      const status = await service.status();
      const h = status.household;
      if (!h || !h.chat || h.demoMode) return;
      marks ??= api.runtime.state.openKeyedStoreV2<{ due?: IsoDate; checkin?: IsoDate }>({ namespace: "schedule", retention: "retained" });
      const clock = localClock(new Date(), h.timeZone);
      const seen = (await marks.lookup("marks")) ?? {};
      const next = { ...seen };
      if (clock.hour >= (cfg.dueHour ?? 9) && seen.due !== clock.date) {
        await service.due();
        next.due = clock.date;
      }
      if (clock.weekday === (cfg.checkinWeekday ?? "sun").slice(0, 3) && clock.hour >= (cfg.checkinHour ?? 18) && seen.checkin !== clock.date) {
        await service.checkin();
        next.checkin = clock.date;
      }
      if (next.due !== seen.due || next.checkin !== seen.checkin) await marks.register("marks", next);
    };
    api.registerService({
      id: "clawback-schedule",
      start: () => {
        timer = setInterval(() => void tick().catch((e: unknown) => api.logger.warn(`clawback schedule: ${String(e)}`)), 10 * 60_000);
        void tick().catch((e: unknown) => api.logger.warn(`clawback schedule: ${String(e)}`));
      },
      stop: () => {
        if (timer) clearInterval(timer);
      },
    });

    // ---------------------------------------------------------------- operations
    const ops = createOperations(service, { demoAvailable: Boolean(demo) });
    const adapt = (ctx: FeatureInvocationContext): OperationContext => ({
      caller: (asMember) => callerFrom(ctx, asMember),
      chat: () => chatFromTool(ctx),
      fromPage: ctx.source === "session-action",
    });
    const handlers = Object.fromEntries(
      Object.entries(ops).map(([name, run]) => [name, (input: never, ctx: FeatureInvocationContext) => (run as (i: never, c: OperationContext) => Promise<unknown>)(input, adapt(ctx))]),
    );
    return handlers as { [K in OperationName]: (input: OpInput<K>, ctx: FeatureInvocationContext) => Promise<OpOutput<K>> };
  },
});

// The feature plus ClawBack's settings, the way OpenClaw's bundled knowledge
// plugin does it: the entry carries the schema at runtime, and the authoring
// metadata that `openclaw plugins build` reads carries it into the manifest.
const entry = definePluginEntry({ ...feature, configSchema: buildJsonPluginConfigSchema(CONFIG_JSON_SCHEMA) });
Object.defineProperty(entry, toolPluginMetadataSymbol, {
  value: { ...getToolPluginMetadata(feature), configSchema: CONFIG_JSON_SCHEMA },
  enumerable: false,
});

export default entry;
