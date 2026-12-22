"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Block } from "../engine/digest.js";
import { errorText } from "../ui/api.js";
import { ClawMark, Icon } from "../ui/bits.js";
import { Confirmed } from "../ui/Confirmed.js";
import { ToggleGroup, ToggleGroupItem } from "../ui/shadcn/toggle-group.js";
import { STORY, type ChatEntry, type LocalClawback } from "./local-api.js";

// A stand-in for the family's Telegram group. In OpenClaw these are real
// Telegram messages with inline buttons; here the same messages and the same
// tap handling run in the browser.

const BUTTON_STYLE: Record<string, string> = {
  primary: "cb:text-claw",
  success: "cb:text-ok",
  danger: "cb:text-danger",
  secondary: "cb:text-ink",
};

function Blocks({ blocks, onTap, disabled }: { blocks: Block[]; onTap: (value: string) => void; disabled: boolean }) {
  return (
    <>
      {blocks.map((b, i) => {
        if (b.type === "text") return <p key={i} className="cb:whitespace-pre-line cb:text-[13.5px] cb:text-strong">{b.text}</p>;
        if (b.type === "context") return <p key={i} className="cb:whitespace-pre-line cb:text-xs cb:text-muted">{b.text}</p>;
        if (b.type === "divider") return <hr key={i} className="cb:my-1 cb:border-0 cb:border-t cb:border-line" />;
        return (
          <div key={i} className="cb:mt-1 cb:grid cb:gap-1" style={{ gridTemplateColumns: `repeat(${Math.min(3, b.buttons.length)}, minmax(0, 1fr))` }}>
            {b.buttons.map((btn) => (
              <button
                key={btn.action.value}
                type="button"
                disabled={disabled}
                onClick={() => onTap(btn.action.value)}
                className={`cb:focus-ring cb:truncate cb:rounded-lg cb:bg-subtle cb:px-2 cb:py-1.5 cb:text-center cb:text-[12.5px] cb:font-semibold cb:transition-colors cb:hover:bg-hover cb:disabled:opacity-50 ${
                  BUTTON_STYLE[btn.style ?? "secondary"] ?? "cb:text-ink"
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>
        );
      })}
    </>
  );
}

function Avatar({ name, bot }: { name: string; bot?: boolean }) {
  if (bot) return <ClawMark size={28} />;
  return (
    <span className="cb:grid cb:size-7 cb:shrink-0 cb:place-items-center cb:rounded-full cb:bg-info-subtle cb:text-xs cb:font-bold cb:text-info" aria-hidden="true">
      {name.slice(0, 1)}
    </span>
  );
}

function Entry({ e, names, onTap, busy }: { e: ChatEntry; names: Record<string, string>; onTap: (id: number, v: string) => void; busy: boolean }) {
  if (e.kind === "note") {
    return (
      <li className="cb:flex cb:justify-center">
        <span className="cb:rounded-full cb:bg-subtle cb:px-3 cb:py-1 cb:text-center cb:text-xs cb:font-medium cb:text-muted">{e.text}</span>
      </li>
    );
  }
  const bot = e.kind !== "person";
  const name = e.kind === "person" ? (names[e.who] ?? e.who) : "ClawBack";
  return (
    <li className="cb:flex cb:items-end cb:gap-2 cb-pop-in">
      <Avatar name={name} bot={bot} />
      <div className={`cb:flex cb:min-w-0 cb:max-w-[92%] cb:flex-col cb:gap-1 cb:rounded-2xl cb:rounded-bl-md cb:px-3 cb:py-2 ${bot ? "cb:border cb:border-line cb:bg-raised" : "cb:bg-subtle"}`}>
        <p className={`cb:text-xs cb:font-semibold ${bot ? "cb:text-claw" : "cb:text-info"}`}>{name}</p>
        {e.kind === "person" ? (
          <>
            <p className="cb:text-[13.5px] cb:text-strong">{e.text}</p>
            {e.attachments?.map((a) => (
              <span key={a} className="cb:flex cb:items-center cb:gap-2 cb:rounded-lg cb:bg-raised cb:px-2 cb:py-1.5 cb:text-xs cb:text-ink">
                <Icon name="file" size={14} className="cb:text-muted" />
                {a}
              </span>
            ))}
            {e.quote ? (
              <details className="cb:rounded-lg cb:border-l-2 cb:border-info cb:bg-raised cb:px-2 cb:py-1 cb:text-xs">
                <summary className="cb:cursor-pointer cb:text-muted">Forwarded message</summary>
                <pre className="cb:mt-1 cb:whitespace-pre-wrap cb:font-sans cb:text-ink">{e.quote}</pre>
              </details>
            ) : null}
          </>
        ) : e.kind === "agent" ? (
          <>
            <p className="cb:text-[13.5px] cb:text-strong">{e.text}</p>
            <p className="cb:flex cb:flex-wrap cb:gap-1">
              {e.tools.map((t, i) => (
                <span key={`${t}-${i}`} className="cb:rounded cb:bg-subtle cb:px-1.5 cb:py-px cb:font-mono cb:text-[10.5px] cb:text-muted" title="The tool the OpenClaw agent called">
                  {t}
                </span>
              ))}
            </p>
          </>
        ) : (
          <>
            {e.message.presentation.title ? <p className="cb:text-[13.5px] cb:font-semibold cb:text-strong">{e.message.presentation.title}</p> : null}
            <Blocks blocks={e.message.presentation.blocks} disabled={busy} onTap={(v) => onTap(e.id, v)} />
            {e.edited ? (
              <p className="cb:text-[11px] cb:text-muted">
                edited{e.answeredBy ? ` · answered by ${e.answeredBy}` : ""}
              </p>
            ) : null}
          </>
        )}
      </div>
    </li>
  );
}

export function ChatPanel({ api }: { api: LocalClawback }) {
  const subscribe = useCallback(
    (cb: () => void) => {
      const a = api.onChat(cb);
      const b = api.onChanged(cb);
      return () => {
        a();
        b();
      };
    },
    [api],
  );
  const chat = useSyncExternalStore(subscribe, () => api.chat, () => api.chat);
  const household = useSyncExternalStore(subscribe, () => api.household, () => api.household);
  const step = useSyncExternalStore(subscribe, () => api.storyStep, () => api.storyStep);
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const count = chat.length;

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [count, chat]);

  const names = Object.fromEntries((household?.members ?? []).map((m) => [m.id, m.name]));
  const persona = household?.actingAs ?? household?.members[0]?.id ?? null;

  const guard = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      api.notify(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  };

  const next = STORY[step];

  return (
    <div className="cb:flex cb:h-full cb:min-h-0 cb:flex-col cb:bg-surface">
      <header className="cb:flex cb:flex-wrap cb:items-center cb:justify-between cb:gap-2 cb:border-b cb:border-line cb:px-4 cb:py-3">
        <div>
          <h2 className="cb:text-[15px] cb:font-semibold cb:text-strong">Family chat</h2>
          <p className="cb:text-xs cb:text-muted">Simulated · in OpenClaw this is your Telegram group</p>
        </div>
        {household ? (
          <ToggleGroup
            type="single"
            value={persona ?? ""}
            disabled={busy}
            aria-label="Tapping as"
            className="cb:gap-1 cb:rounded-full cb:border-transparent cb:bg-subtle"
            onValueChange={(memberId) => memberId && void guard(async () => void (await api.invoke("demo", { action: "act_as", memberId })))}
          >
            {household.members.map((m) => (
              <ToggleGroupItem
                key={m.id}
                value={m.id}
                className="cb:rounded-full cb:px-2.5 cb:font-semibold cb:data-[state=on]:bg-claw cb:data-[state=on]:text-on-claw"
              >
                {m.name}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        ) : null}
      </header>
      {household ? (
        <p className="cb:border-b cb:border-line cb:bg-raised cb:px-4 cb:py-1.5 cb:text-xs cb:text-muted">
          Taps count as <span className="cb:font-semibold cb:text-strong">{names[persona ?? ""] ?? "nobody"}</span>. Switch to answer as someone else.
        </p>
      ) : null}

      <div className="cb:min-h-0 cb:flex-1 cb:overflow-y-auto cb:px-3 cb:py-4" aria-live="polite">
        {chat.length === 0 ? (
          <div className="cb:flex cb:h-full cb:flex-col cb:items-center cb:justify-center cb:gap-2 cb:px-6 cb:text-center">
            <ClawMark size={40} />
            <p className="cb:text-[13px] cb:text-muted">The Riveras' group chat is quiet. Start the story below, or load the whole sample at once from the dashboard.</p>
          </div>
        ) : (
          <ol className="cb:flex cb:flex-col cb:gap-3">
            {chat.map((e) => (
              <Entry key={e.id} e={e} names={names} busy={busy} onTap={(id, v) => void guard(() => api.tap(id, v))} />
            ))}
          </ol>
        )}
        <div ref={end} />
      </div>

      <footer className="cb:flex cb:flex-col cb:gap-2 cb:border-t cb:border-line cb:p-3">
        {next ? (
          <>
            <button type="button" className="cb:btn cb:btn-primary cb:focus-ring cb:w-full cb:justify-between" disabled={busy} onClick={() => void guard(() => api.playNext())}>
              <span className="cb:truncate">{next.label}</span>
              <span className="cb:flex cb:items-center cb:gap-1 cb:text-xs cb:opacity-80">
                {step + 1}/{STORY.length}
                <Icon name="chevronRight" size={14} />
              </span>
            </button>
            <p className="cb:text-xs cb:text-muted">{step > 0 ? STORY[step - 1]!.hint : next.hint}</p>
          </>
        ) : (
          <div className="cb:flex cb:items-center cb:justify-between cb:gap-2">
            <p className="cb:text-xs cb:text-muted">That's the whole story. Watch the clawed-back total, then start over any time.</p>
            <Confirmed
              title="Start the demo over?"
              body="The Riveras' chat, statements and decisions are erased, and the story starts again from day one."
              action="Start over"
              disabled={busy}
              quiet={false}
              className="cb:shrink-0"
              onConfirm={() => void guard(async () => void (await api.invoke("demo", { action: "reset" })))}
            >
              Start over
            </Confirmed>
          </div>
        )}
      </footer>
    </div>
  );
}
