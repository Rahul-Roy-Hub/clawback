"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../ui/bits.js";
import { Dashboard } from "../ui/Dashboard.js";
import { ChatPanel } from "./ChatPanel.js";
import { LocalClawback, type Toast } from "./local-api.js";

// The standalone demo: ClawBack's dashboard beside a simulated family chat,
// both driven by the real engine in the browser.

type Mode = "light" | "dark";
const THEME_KEY = "clawback-theme";

function useTheme(): [Mode, () => void] {
  const [mode, setMode] = useState<Mode>("dark");
  useEffect(() => {
    setMode(document.documentElement.dataset.themeMode === "light" ? "light" : "dark");
  }, []);
  const toggle = () => {
    const next: Mode = mode === "light" ? "dark" : "light";
    document.documentElement.dataset.themeMode = next;
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // Not saved; the toggle still works for this visit.
    }
    setMode(next);
  };
  return [mode, toggle];
}

function Toaster({ api }: { api: LocalClawback }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const ref = useRef<HTMLDivElement>(null);
  // A manual popover sits in the browser's top layer, so toasts stay visible
  // above an open drawer or dialog. Re-showing it moves it to the top.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el?.showPopover) return;
    if (el.matches(":popover-open")) el.hidePopover();
    if (toasts.length) el.showPopover();
  }, [toasts]);
  useEffect(
    () =>
      api.onToast((t) => {
        if (!t.message.trim()) return;
        setToasts((all) => [...all.slice(-2), t]);
        setTimeout(() => setToasts((all) => all.filter((x) => x.id !== t.id)), t.severity === "error" ? 7000 : 4200);
      }),
    [api],
  );
  return (
    <div
      ref={ref}
      popover="manual"
      className="cb:pointer-events-none cb:fixed cb:inset-x-0 cb:top-auto cb:bottom-4 cb:z-50 cb:m-0 cb:h-auto cb:w-auto cb:flex-col cb:items-center cb:gap-2 cb:overflow-visible cb:border-0 cb:bg-transparent cb:px-4 cb:py-0 cb:[&:popover-open]:flex"
    >
      {toasts.map((t) => (
        <p
          key={t.id}
          role={t.severity === "error" ? "alert" : "status"}
          className={`cb:pointer-events-auto cb:flex cb:max-w-md cb:items-start cb:gap-2 cb:rounded-ctl cb:border cb:px-3.5 cb:py-2.5 cb:text-[13px] cb:shadow-pop cb-pop-in ${
            t.severity === "error" ? "cb:border-danger cb:bg-surface cb:text-danger" : "cb:border-line cb:bg-raised cb:text-strong"
          }`}
        >
          <Icon name={t.severity === "error" ? "alert" : "check"} size={15} className="cb:mt-0.5" />
          {t.message}
        </p>
      ))}
    </div>
  );
}

export function WebDemo() {
  const [api, setApi] = useState<LocalClawback | null>(null);
  const [tab, setTab] = useState<"dashboard" | "chat">("dashboard");
  const [mode, toggleTheme] = useTheme();

  useEffect(() => {
    const a = new LocalClawback();
    setApi(a);
    return () => a.dispose();
  }, []);

  return (
    <div className="cb-root cb:min-h-dvh cb:bg-canvas">
      <div className="cb:sticky cb:top-0 cb:z-30 cb:flex cb:flex-wrap cb:items-center cb:gap-x-3 cb:gap-y-2 cb:border-b cb:border-line cb:bg-surface/90 cb:px-4 cb:py-2 cb:backdrop-blur cb:sm:px-6">
        <p className="cb:flex cb:min-w-0 cb:flex-1 cb:items-center cb:gap-2 cb:text-xs cb:text-muted">
          <span className="cb:pill cb:bg-claw-subtle cb:text-claw">Web demo</span>
          <span className="cb:truncate">
            Runs entirely in your browser on a fictional household. In OpenClaw, this page lives in the Control UI and the chat is your Telegram group.
          </span>
        </p>
        <div className="cb:flex cb:rounded-full cb:bg-subtle cb:p-0.5 cb:xl:hidden" role="tablist" aria-label="View">
          {(["dashboard", "chat"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`cb:focus-ring cb:rounded-full cb:px-3 cb:py-1 cb:text-xs cb:font-semibold ${tab === t ? "cb:bg-raised cb:text-strong" : "cb:text-muted"}`}
            >
              {t === "dashboard" ? "Dashboard" : "Family chat"}
            </button>
          ))}
        </div>
        <button type="button" className="cb:btn cb:btn-quiet cb:focus-ring cb:size-8 cb:p-0" onClick={toggleTheme} aria-label={mode === "light" ? "Switch to dark theme" : "Switch to light theme"}>
          <Icon name={mode === "light" ? "moon" : "sun"} />
        </button>
      </div>

      {api ? (
        <div className="cb:xl:grid cb:xl:grid-cols-[minmax(0,1fr)_400px]">
          <main className={tab === "dashboard" ? "" : "cb:hidden cb:xl:block"}>
            <Dashboard api={api} />
          </main>
          <aside
            aria-label="Family chat"
            className={`cb:border-line cb:xl:sticky cb:xl:top-[45px] cb:xl:block cb:xl:h-[calc(100dvh-45px)] cb:xl:border-l ${tab === "chat" ? "cb:h-[calc(100dvh-45px)]" : "cb:hidden"}`}
          >
            <ChatPanel api={api} />
          </aside>
          <Toaster api={api} />
        </div>
      ) : (
        <p className="cb:p-8 cb:text-[13px] cb:text-muted">Loading ClawBack…</p>
      )}
    </div>
  );
}
