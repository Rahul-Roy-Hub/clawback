import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Household, SubView } from "./api.js";
import { initials, memberLabel, statusInfo, type IconName, type Tone } from "./model.js";
import { cn } from "./shadcn/cn.js";

// Small shared pieces: icons, pills, chips, monograms and the counter hook.

const PATHS: Record<IconName | "x" | "upload" | "calendar" | "chevronLeft" | "chevronRight" | "chevronDown" | "chevronUp" | "more" | "plus" | "file" | "users" | "sparkle" | "list" | "chart" | "sun" | "moon" | "arrowUp" | "copy", ReactNode> = {
  dot: <circle cx="8" cy="8" r="3" fill="currentColor" stroke="none" />,
  check: <path d="M3.5 8.5l3 3 6-7" />,
  alert: (
    <>
      <path d="M8 2.5l6 11H2z" />
      <path d="M8 6.5v3M8 11.6v.1" />
    </>
  ),
  clock: (
    <>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M8 5v3.2l2 1.3" />
    </>
  ),
  hand: <path d="M5.5 8V4a1 1 0 0 1 2 0v3.5V3a1 1 0 0 1 2 0v4.5V4a1 1 0 0 1 2 0v5.5c0 2.5-1.6 4-4 4-1.6 0-2.6-.8-3.4-2L2.6 8.8a1 1 0 0 1 1.6-1.2L5.5 9" />,
  help: (
    <>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M6.4 6.3a1.7 1.7 0 0 1 3.2.6c0 1.2-1.6 1.4-1.6 2.5M8 11.4v.1" />
    </>
  ),
  hourglass: <path d="M4.5 2.5h7M4.5 13.5h7M5 2.5c0 3 6 3.5 6 5.5s-6 2.5-6 5.5M11 2.5c0 3-6 3.5-6 5.5s6 2.5 6 5.5" />,
  heart: <path d="M8 13s-5-3-5-6.5A2.7 2.7 0 0 1 8 5a2.7 2.7 0 0 1 5 1.5C13 10 8 13 8 13z" />,
  pause: <path d="M6 4.5v7M10 4.5v7" />,
  minus: <path d="M4 8h8" />,
  x: <path d="M4 4l8 8M12 4l-8 8" />,
  upload: <path d="M8 10.5V3M5 6l3-3 3 3M3 10.5v2h10v-2" />,
  calendar: (
    <>
      <rect x="2.5" y="3.5" width="11" height="10" rx="2" />
      <path d="M2.5 6.5h11M5.5 2v3M10.5 2v3" />
    </>
  ),
  chevronLeft: <path d="M10 3.5L5.5 8l4.5 4.5" />,
  chevronRight: <path d="M6 3.5L10.5 8 6 12.5" />,
  chevronDown: <path d="M3.5 6L8 10.5 12.5 6" />,
  plus: <path d="M8 3.5v9M3.5 8h9" />,
  chevronUp: <path d="M3.5 10L8 5.5 12.5 10" />,
  more: (
    <>
      <circle cx="3.5" cy="8" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="8" cy="8" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="12.5" cy="8" r="1.1" fill="currentColor" stroke="none" />
    </>
  ),
  file: <path d="M4 1.5h5l3 3v10H4zM9 1.5v3h3M6 8h4M6 10.5h4" />,
  users: (
    <>
      <circle cx="6" cy="5.5" r="2.2" />
      <path d="M2 13c.4-2.2 2-3.5 4-3.5s3.6 1.3 4 3.5" />
      <path d="M10.5 3.6a2.2 2.2 0 0 1 0 4M12 9.8c1 .5 1.7 1.6 2 3.2" />
    </>
  ),
  sparkle: <path d="M8 2l1.3 3.7L13 7l-3.7 1.3L8 12l-1.3-3.7L3 7l3.7-1.3z" />,
  list: <path d="M5.5 4.5h8M5.5 8h8M5.5 11.5h8M2.5 4.5h.1M2.5 8h.1M2.5 11.5h.1" />,
  chart: <path d="M2.5 13.5h11M4.5 11V8M8 11V4.5M11.5 11V6.5" />,
  sun: (
    <>
      <circle cx="8" cy="8" r="2.8" />
      <path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1 1M11.6 11.6l1 1M3.4 12.6l1-1M11.6 4.4l1-1" />
    </>
  ),
  moon: <path d="M13 9.5A5.5 5.5 0 0 1 6.5 3a5.5 5.5 0 1 0 6.5 6.5z" />,
  arrowUp: <path d="M8 13V3.5M4.5 7L8 3.5 11.5 7" />,
  copy: <path d="M5.5 5.5h7v8h-7zM3.5 10.5v-8h7" />,
};

export type AnyIcon = keyof typeof PATHS;

export function Icon({ name, size = 16, className, label }: { name: AnyIcon; size?: number; className?: string; label?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {PATHS[name]}
    </svg>
  );
}

/** ClawBack's mark: a lobster claw closing on a coin. */
export function ClawMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="var(--clawback-claw)" />
      <path
        d="M9 21.5c-2.6-4.4-1.6-10 3-12.6 2.3-1.3 5-1.3 7 .1l-3.4 3.3c-1.3-.5-2.8-.2-3.7.9-1.3 1.6-1 4 .6 5.3l3.4-3.3c1.2 2.3.8 5.2-1.2 7-2 1.8-4.6 1.4-5.7-.7z"
        fill="var(--clawback-on-claw)"
      />
      <circle cx="22.5" cy="20.5" r="4" fill="none" stroke="var(--clawback-on-claw)" strokeWidth="1.8" />
    </svg>
  );
}

const TONE_CLASS: Record<Tone, string> = {
  neutral: "cb:bg-subtle cb:text-ink",
  info: "cb:bg-info-subtle cb:text-info",
  good: "cb:bg-ok-subtle cb:text-ok",
  warn: "cb:bg-warn-subtle cb:text-warn",
  serious: "cb:bg-claw-subtle cb:text-claw",
  critical: "cb:bg-danger-subtle cb:text-danger",
};

export function Pill({ tone, icon, children }: { tone: Tone; icon?: AnyIcon; children: ReactNode }) {
  return (
    <span className={`cb:pill ${TONE_CLASS[tone]}`}>
      {icon ? <Icon name={icon} size={13} /> : null}
      {children}
    </span>
  );
}

export function StatusPill({ sub, household }: { sub: SubView; household: Household | null }) {
  const s = statusInfo(sub, household);
  return (
    <Pill tone={s.tone} icon={s.icon}>
      {s.label}
    </Pill>
  );
}

export function OwnerChip({ ownerId, household }: { ownerId: string | null; household: Household | null }) {
  if (!ownerId) {
    return (
      <span className="cb:inline-flex cb:items-center cb:gap-1.5 cb:rounded-full cb:border cb:border-dashed cb:border-line-strong cb:px-2 cb:py-px cb:text-xs cb:text-muted">
        No owner yet
      </span>
    );
  }
  const name = memberLabel(household, ownerId);
  return (
    <span className="cb:inline-flex cb:items-center cb:gap-1.5 cb:rounded-full cb:bg-subtle cb:py-px cb:pr-2 cb:pl-px cb:text-xs cb:font-medium cb:text-strong">
      <MemberAvatar id={ownerId} name={name} />
      {name}
    </span>
  );
}

/** A family member's initial in a small circle; the whole family gets a group icon. */
export function MemberAvatar({ id, name, className = "cb:bg-raised" }: { id: string; name: string; className?: string }) {
  return (
    <span className={cn("cb:grid cb:size-[18px] cb:shrink-0 cb:place-items-center cb:rounded-full cb:text-[10px] cb:font-bold cb:text-ink", className)} aria-hidden="true">
      {id === "everyone" ? <Icon name="users" size={11} /> : name.slice(0, 1)}
    </span>
  );
}

export function Monogram({ name, size = 40, accent = false }: { name: string; size?: number; accent?: boolean }) {
  return (
    <span
      className={`cb:grid cb:shrink-0 cb:place-items-center cb:rounded-[12px] cb:font-semibold cb:tracking-tight ${
        accent ? "cb:bg-claw-subtle cb:text-claw" : "cb:bg-subtle cb:text-strong"
      }`}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}

export function SectionTitle({ title, hint, children }: { title: string; hint?: ReactNode; children?: ReactNode }) {
  return (
    <div className="cb:flex cb:flex-wrap cb:items-end cb:justify-between cb:gap-x-4 cb:gap-y-2">
      <div className="cb:min-w-0">
        <h2 className="cb:text-[15px] cb:font-semibold cb:text-strong">{title}</h2>
        {hint ? <p className="cb:mt-0.5 cb:text-[13px] cb:text-muted">{hint}</p> : null}
      </div>
      {children}
    </div>
  );
}

/** Counts up (or down) to a new value; no motion when the person prefers less. */
export function useAnimatedNumber(target: number, durationMs = 1100): number {
  const [shown, setShown] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    const start = from.current;
    if (reduce || start === target) {
      from.current = target;
      setShown(target);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / durationMs);
      const eased = 1 - Math.pow(1 - p, 3);
      const v = Math.round(start + (target - start) * eased);
      setShown(v);
      from.current = v;
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, durationMs]);
  return shown;
}

/** Remembers whether a value went up since the last render, for a one-off glow. */
export function useRose(value: number): boolean {
  const prev = useRef(value);
  const [rose, setRose] = useState(false);
  useEffect(() => {
    if (value > prev.current) {
      setRose(true);
      const t = setTimeout(() => setRose(false), 950);
      prev.current = value;
      return () => clearTimeout(t);
    }
    prev.current = value;
    return undefined;
  }, [value]);
  return rose;
}
