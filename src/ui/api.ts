import type { OperationName, OpInput, OpOutput } from "../plugin/operations.js";

// What the dashboard needs from its host. Inside OpenClaw this is the feature
// client over the Gateway; in the standalone web demo it is the same
// operations running in the browser.

export type { OperationName, OpInput, OpOutput };

export interface ClawbackApi {
  /** "openclaw": the page inside the Control UI. "web": the standalone demo. */
  readonly surface: "openclaw" | "web";
  invoke<K extends OperationName>(op: K, input: OpInput<K>): Promise<OpOutput<K>>;
  /** Called whenever ClawBack's data changed, from any surface (a chat tap, the agent, the page). */
  onChanged(listener: () => void): () => void;
  /** Report the outcome of something the person did, once. */
  notify(message: string, severity: "info" | "error"): void;
}

export type Overview = OpOutput<"overview">;
export type SubView = Overview["subscriptions"][number];
export type Details = OpOutput<"details">;
export type StatusResult = OpOutput<"status">;
export type Household = NonNullable<StatusResult["household"]>;
export type ImportResult = OpOutput<"upload_statement">;
export type DecideAction = OpInput<"decide">["action"];

export function errorText(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  return m.trim() || "Something went wrong.";
}
