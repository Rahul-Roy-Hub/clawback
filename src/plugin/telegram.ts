import type { ChatMessage } from "../engine/digest.js";

// A tapped message is edited in place through the Telegram callback context,
// which takes text plus inline-keyboard rows rather than a presentation.

export interface TelegramButton {
  text: string;
  callback_data: string;
}

export interface TelegramEdit {
  text: string;
  buttons: TelegramButton[][];
}

/** Three buttons a row keeps member names readable on a phone. */
export const BUTTONS_PER_ROW = 3;

export function toTelegram(message: ChatMessage): TelegramEdit {
  const p = message.presentation;
  const lines: string[] = [];
  if (p.title) lines.push(p.title);
  const buttons: TelegramButton[][] = [];
  for (const b of p.blocks) {
    if (b.type === "text" || b.type === "context") lines.push(b.text);
    else if (b.type === "buttons") {
      for (let i = 0; i < b.buttons.length; i += BUTTONS_PER_ROW) {
        buttons.push(b.buttons.slice(i, i + BUTTONS_PER_ROW).map((x) => ({ text: x.label, callback_data: x.action.value })));
      }
    }
  }
  return { text: lines.join("\n") || "…", buttons };
}

/** The value as ClawBack builds it, whatever wrapping the channel adds around the namespace. */
export function callbackFromParts(namespace: string, payload: string, data: string): string {
  if (namespace === "cb" && payload) return `cb:${payload}`;
  return data;
}
