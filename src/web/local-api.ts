import { formatDay } from "../engine/dates.js";
import type { ChatMessage } from "../engine/digest.js";
import type { Household } from "../engine/types.js";
import { createOperations, type OperationContext, type Operations } from "../plugin/operations.js";
import { ClawbackError, ClawbackService, type ChatTarget, type HouseholdStore } from "../plugin/service.js";
import type { ClawbackApi, OperationName, OpInput, OpOutput } from "../ui/api.js";
import { DEMO_FILES, DEMO_MANIFEST } from "./demo-assets.generated.js";

// The standalone web demo's backend: ClawBack's real service and operations,
// running in the browser on the fictional sample household. Nothing leaves
// the browser; state lives in localStorage. Messages ClawBack would post to
// Telegram land in a simulated family chat instead.

const KEY = "clawback-web-demo-v1";
const MAX_CHAT = 400;
export const WEB_CHAT: ChatTarget = { channel: "web", target: "family-chat" };
const webId = (memberId: string) => `web-${memberId}`;

export type ChatEntry =
  | { id: number; kind: "bot"; message: ChatMessage; edited?: boolean; answeredBy?: string }
  | { id: number; kind: "person"; who: string; text: string; attachments?: string[]; quote?: string }
  | { id: number; kind: "agent"; text: string; tools: string[] }
  | { id: number; kind: "note"; text: string };

type NewEntry = ChatEntry extends infer E ? (E extends { id: number } ? Omit<E, "id"> : never) : never;

export interface Toast {
  id: number;
  message: string;
  severity: "info" | "error";
}

export interface StoryStep {
  who: string;
  label: string;
  hint: string;
}

interface Saved {
  household: Household | null;
  chat: ChatEntry[];
  nextId: number;
  story: number;
}

const EMPTY: Saved = { household: null, chat: [], nextId: 1, story: 0 };

function read(): Saved {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (!raw) return structuredClone(EMPTY);
    const s = JSON.parse(raw) as Saved;
    return { ...structuredClone(EMPTY), ...s };
  } catch {
    return structuredClone(EMPTY);
  }
}

const sampleFile = (rel: string): string => {
  const text = DEMO_FILES[rel];
  if (text === undefined) throw new ClawbackError(`The sample file ${rel} isn't bundled.`, "no_demo");
  return text;
};

export const STORY: StoryStep[] = [
  { who: "maya", label: "Maya: “Set up ClawBack for Maya, Sam and Leo”", hint: "The agent sets up the household and binds this chat." },
  { who: "maya", label: "Maya sends two checking-account exports", hint: "ClawBack posts what it found, then asks whose each item is. Switch to Leo and tap “Leo” on Xbox Game Pass." },
  { who: "sam", label: "Sam sends his card export", hint: "Try: as Maya, cancel the YouTube Premium duplicate, then tap “Done”." },
  { who: "sam", label: "Sam forwards the Disney+ trial receipt", hint: "ClawBack checks every value against the receipt before logging it." },
  { who: "", label: "Move the demo clock to Thu Dec 24", hint: "The trial alarm arrives. As Leo, tap “I'll cancel it”, then “Done”." },
  { who: "", label: "Move to Wed Jan 6: January statements arrive", hint: "ClawBack checks every cancellation against the new statements." },
];

export class LocalClawback implements ClawbackApi {
  readonly surface = "web" as const;
  private state: Saved = read();
  private readonly changed = new Set<() => void>();
  private readonly chatListeners = new Set<() => void>();
  private readonly toastListeners = new Set<(t: Toast) => void>();
  private toastId = 1;
  private readonly service: ClawbackService;
  private readonly ops: Operations;
  private readonly pageCtx: OperationContext = {
    caller: (asMember) => ({ via: "page", ...(asMember ? { memberId: asMember } : {}) }),
    chat: () => WEB_CHAT,
    fromPage: true,
  };

  constructor() {
    const store: HouseholdStore = {
      load: async () => structuredClone(this.state.household),
      save: async (h) => {
        this.state.household = structuredClone(h);
        this.persist();
        this.emitChanged();
      },
      clear: async () => {
        this.state = structuredClone(EMPTY);
        this.persist();
        this.emitChanged();
        this.emitChat();
      },
    };
    this.service = new ClawbackService({
      store,
      sender: { send: async (_target, message) => this.push({ kind: "bot", message }) },
      readStatement: async (ref) => {
        const rel = ref.replace(/^demo:/u, "");
        return { text: sampleFile(rel), fileName: rel.split("/").pop() ?? rel };
      },
      demo: { manifest: DEMO_MANIFEST, readFile: sampleFile },
      log: (m) => console.warn(m),
    });
    this.ops = createOperations(this.service, { demoAvailable: true });
    globalThis.addEventListener?.("storage", this.onStorage);
  }

  /** Other tabs of the demo share the same household. */
  private readonly onStorage = (e: StorageEvent) => {
    if (e.key !== KEY) return;
    this.state = read();
    this.emitChanged();
    this.emitChat();
  };

  dispose(): void {
    globalThis.removeEventListener?.("storage", this.onStorage);
  }

  // ---------------------------------------------------------------- ClawbackApi

  async invoke<K extends OperationName>(op: K, input: OpInput<K>): Promise<OpOutput<K>> {
    const run = this.ops[op] as (i: OpInput<K>, c: OperationContext) => Promise<OpOutput<K>>;
    const out = await run(input, this.pageCtx);
    if (op === "demo") await this.afterDemo(input as OpInput<"demo">);
    return out;
  }

  onChanged(listener: () => void): () => void {
    this.changed.add(listener);
    return () => this.changed.delete(listener);
  }

  notify(message: string, severity: "info" | "error"): void {
    const t = { id: this.toastId++, message, severity };
    for (const l of this.toastListeners) l(t);
  }

  // ---------------------------------------------------------------- web extras

  onToast(listener: (t: Toast) => void): () => void {
    this.toastListeners.add(listener);
    return () => this.toastListeners.delete(listener);
  }

  onChat(listener: () => void): () => void {
    this.chatListeners.add(listener);
    return () => this.chatListeners.delete(listener);
  }

  get chat(): readonly ChatEntry[] {
    return this.state.chat;
  }

  get storyStep(): number {
    return this.state.story;
  }

  get household(): Household | null {
    return this.state.household;
  }

  /** A tap on a button in the simulated chat, by whoever the demo is acting as. */
  async tap(entryId: number, value: string): Promise<void> {
    const h = this.state.household;
    const persona = h?.actingAs ?? h?.members[0]?.id ?? null;
    try {
      const reply = await this.service.handleCallback({ value, ...(persona ? { telegramUserId: webId(persona) } : {}) });
      const name = h?.members.find((m) => m.id === persona)?.name;
      if (reply.edit) {
        const edit = reply.edit;
        this.state.chat = this.state.chat.map((e) =>
          e.id === entryId && e.kind === "bot" ? { ...e, message: edit, edited: true, ...(name ? { answeredBy: name } : {}) } : e,
        );
      }
      for (const m of reply.followUps) this.push({ kind: "bot", message: m }, false);
      this.persist();
      this.emitChat();
    } catch (e) {
      this.notify(e instanceof Error ? e.message : String(e), "error");
    }
  }

  /** Plays the next scripted family message, as the agent would handle it in OpenClaw. */
  async playNext(): Promise<void> {
    const step = this.state.story;
    const chatAs = (memberId: string): OperationContext => ({ caller: () => ({ via: "chat", memberId }), chat: () => WEB_CHAT, fromPage: false });
    switch (step) {
      case 0: {
        this.push({ kind: "person", who: "maya", text: "Set up ClawBack for Maya, Sam and Leo 🙏" });
        await this.ops.demo({ action: "setup" }, chatAs("maya"));
        await this.afterDemo({ action: "setup" });
        this.push({ kind: "agent", text: "Done! ClawBack is set up for Maya, Sam and Leo, and it'll post here. Send me your statement exports (CSV) whenever you're ready.", tools: ["clawback_setup"] });
        break;
      }
      case 1: {
        const files = DEMO_MANIFEST.statements.filter((s) => s.accountId === "maya-checking");
        this.push({ kind: "person", who: "maya", text: "Here are our checking exports", attachments: files.map((f) => f.file.split("/").pop()!) });
        for (const f of files) await this.ops.import_statement({ file: `demo:${f.file}`, accountId: f.accountId }, chatAs("maya"));
        this.push({ kind: "agent", text: "Got both. ClawBack's questions are above 👆, tap to answer.", tools: ["clawback_import_statement", "clawback_import_statement"] });
        break;
      }
      case 2: {
        const files = DEMO_MANIFEST.statements.filter((s) => s.accountId === "sam-card");
        this.push({ kind: "person", who: "sam", text: "And my card", attachments: files.map((f) => f.file.split("/").pop()!) });
        for (const f of files) await this.ops.import_statement({ file: `demo:${f.file}`, accountId: f.accountId }, chatAs("sam"));
        this.push({ kind: "agent", text: "Imported. A few more questions above 👆", tools: ["clawback_import_statement"] });
        break;
      }
      case 3: {
        const receipt = sampleFile("receipts/disney-plus-trial.txt");
        this.push({ kind: "person", who: "sam", text: "Fwd: Your Disney+ free trial has started", quote: receipt });
        const r = await this.ops.log_trial(
          { service: "Disney+", start: "December 19, 2026", length: "7-day", price: "$13.99/month", member: "Sam", receiptText: receipt },
          chatAs("sam"),
        );
        this.push({
          kind: "agent",
          text: r.cancelBy ? `Logged. Cancel by ${formatDay(r.cancelBy)} and you won't pay a cent; I'll remind you before then.` : "Logged the trial.",
          tools: ["clawback_log_trial"],
        });
        break;
      }
      case 4: {
        this.push({ kind: "note", text: "Demo clock → Thu Dec 24" });
        await this.ops.demo({ action: "today", day: "2026-12-24" }, this.pageCtx);
        break;
      }
      case 5: {
        this.push({ kind: "note", text: "Demo clock → Wed Jan 6 · the January statements arrive" });
        await this.ops.demo({ action: "today", day: "2027-01-06" }, this.pageCtx);
        await this.ops.demo({ action: "january" }, this.pageCtx);
        break;
      }
      default:
        return;
    }
    this.state.story = step + 1;
    this.persist();
    this.emitChat();
    this.emitChanged();
  }

  // ---------------------------------------------------------------- internals

  /** After loading the sample, link each member to a web identity and act as the first. */
  private async afterDemo(input: OpInput<"demo">): Promise<void> {
    if (input.action === "reset") {
      this.state = structuredClone(EMPTY);
      this.persist();
      this.emitChat();
      this.emitChanged();
      return;
    }
    if (input.action !== "setup" && input.action !== "load") return;
    const h = this.state.household;
    if (!h) return;
    for (const m of h.members) if (!m.telegramUserId) await this.service.linkMember({ memberId: m.id, telegramUserId: webId(m.id) });
    if (!this.state.household?.actingAs && h.members[0]) await this.service.demo({ action: "act_as", memberId: h.members[0].id });
    if (input.action === "load") {
      this.state.story = 3; // next: Sam forwards the Disney+ receipt
      this.push({ kind: "note", text: "Sample household loaded with every statement imported. The questions ClawBack would have posted are waiting in the dashboard." });
    } else if (this.state.story === 0) {
      this.state.story = 1;
    }
    this.persist();
    this.emitChat();
  }

  private push(entry: NewEntry, notify = true): void {
    // A new array each time, so React sees the change.
    this.state.chat = [...this.state.chat, { ...entry, id: this.state.nextId++ } as ChatEntry].slice(-MAX_CHAT);
    this.persist();
    if (notify) this.emitChat();
  }

  private persist(): void {
    try {
      globalThis.localStorage?.setItem(KEY, JSON.stringify(this.state));
    } catch {
      // Private mode or full storage: the demo still works for this tab.
    }
  }

  private emitChanged(): void {
    for (const l of this.changed) l();
  }

  private emitChat(): void {
    for (const l of this.chatListeners) l();
  }
}
