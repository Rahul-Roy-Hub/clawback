import { useEffect, useMemo, useRef, useState } from "react";
import type { Overview } from "./api.js";
import { Icon, SectionTitle } from "./bits.js";
import { ToggleGroup, ToggleGroupItem } from "./shadcn/toggle-group.js";
import { addDays, longDay, money, shortDay, TIMELINE_KINDS, timelineEvents, type TimelineEvent, type TimelineKind } from "./model.js";

// Next 30 days as a strip chart: one lane per kind of date, a marker per event.
// Shape and lane carry the kind as well as color; a list view holds every value.

const DAYS = 30;
const ROW = 18; // vertical step between stacked markers
const MARKER_GAP = 22; // px between marker centres before they stack
const LANE_PAD = 14;

const SHAPE: Record<TimelineKind, string> = {
  renewal: "cb:rounded-full",
  cancel_by: "cb:rotate-45 cb:rounded-[2px]",
  proof: "cb:rounded-[3px]",
};
const FILL: Record<TimelineKind, string> = { renewal: "cb:bg-k1", cancel_by: "cb:bg-k2", proof: "cb:bg-k3" };

function Shape({ kind, size = 10 }: { kind: TimelineKind; size?: number }) {
  const s = kind === "cancel_by" ? size - 1 : size;
  return <span aria-hidden="true" className={`cb:inline-block ${SHAPE[kind]} ${FILL[kind]}`} style={{ width: s, height: s }} />;
}

function describe(e: TimelineEvent): string {
  if (e.kind === "renewal") return `${e.name} renews ${longDay(e.date)}, ${money(e.amountCents)}`;
  if (e.kind === "cancel_by") return `${e.name}: cancel by ${longDay(e.date)} or pay ${money(e.amountCents)}`;
  return `${e.name}: a statement from ${longDay(e.date)} can prove it stopped`;
}

export function Timeline({ overview, onOpen }: { overview: Overview; onOpen: (subId: string) => void }) {
  const [view, setView] = useState<"chart" | "list">("chart");
  const [hover, setHover] = useState<{ e: TimelineEvent; top: number } | null>(null);
  const events = useMemo(() => timelineEvents(overview, DAYS), [overview]);
  const plotRef = useRef<HTMLDivElement>(null);
  const [plotWidth, setPlotWidth] = useState(600);
  useEffect(() => {
    const el = plotRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => entry && setPlotWidth(entry.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, [view, events.length]);

  // Markers closer than MARKER_GAP pixels stack into rows, so neighbouring
  // days stay apart on a narrow screen too.
  const lanes = useMemo(() => {
    const minDays = MARKER_GAP / Math.max(1, plotWidth / DAYS);
    let top = 0;
    return TIMELINE_KINDS.map((k) => {
      const mine = events.filter((e) => e.kind === k.kind).sort((a, b) => a.offset - b.offset);
      const rowEnds: number[] = [];
      const placed = mine.map((e) => {
        let row = rowEnds.findIndex((end) => e.offset - end >= minDays);
        if (row === -1) row = rowEnds.length;
        rowEnds[row] = e.offset;
        return { e, stack: row };
      });
      const depth = Math.max(1, rowEnds.length);
      const height = LANE_PAD * 2 + (depth - 1) * ROW + 6;
      const lane = { ...k, placed, top, height, depth };
      top += height;
      return lane;
    });
  }, [events, plotWidth]);
  const plotHeight = lanes.reduce((a, l) => a + l.height, 0);
  const ticks = [0, 7, 14, 21, 28];
  const pct = (offset: number) => `${(offset / DAYS) * 100}%`;
  const upcoming = events.slice(0, 3);

  return (
    <section className="cb:card cb:flex cb:min-w-0 cb:flex-col cb:gap-4 cb:p-5" aria-labelledby="cb-timeline-title">
      <SectionTitle title="Next 30 days" hint="Renewals, trial deadlines and the days a statement can prove a cancellation.">
        <div className="cb:flex cb:items-center cb:gap-3">
          <ul className="cb:hidden cb:items-center cb:gap-3 cb:text-xs cb:text-muted cb:md:flex" aria-label="Legend">
            {TIMELINE_KINDS.map((k) => (
              <li key={k.kind} className="cb:flex cb:items-center cb:gap-1.5">
                <Shape kind={k.kind} size={9} />
                {k.label}
              </li>
            ))}
          </ul>
          <ToggleGroup type="single" value={view} onValueChange={(v) => (v === "chart" || v === "list") && setView(v)} aria-label="Timeline view">
            {(["chart", "list"] as const).map((v) => (
              <ToggleGroupItem key={v} value={v}>
                <Icon name={v === "chart" ? "chart" : "list"} size={13} />
                {v === "chart" ? "Chart" : "List"}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
      </SectionTitle>

      {events.length === 0 ? (
        <p className="cb:rounded-ctl cb:bg-subtle cb:px-4 cb:py-6 cb:text-center cb:text-[13px] cb:text-muted">
          Nothing renews, ends or needs proof in the next 30 days.
        </p>
      ) : view === "chart" ? (
        <div className="cb:flex cb:flex-col cb:gap-3">
          <div className="cb:grid cb:grid-cols-[88px_1fr] cb:gap-x-2">
            <div />
            <div className="cb:relative cb:mx-3 cb:h-5 cb:text-[11px] cb:text-muted" aria-hidden="true">
              {ticks.map((o) => (
                <span key={o} className="cb:absolute cb:top-0 cb:-translate-x-1/2 cb:whitespace-nowrap" style={{ left: pct(o) }}>
                  {o === 0 ? "Today" : shortDay(addDays(overview.today, o))}
                </span>
              ))}
            </div>

            <ul className="cb:flex cb:flex-col" aria-hidden="true">
              {lanes.map((l) => (
                <li key={l.kind} className="cb:flex cb:items-center cb:gap-1.5 cb:text-xs cb:font-medium cb:text-ink" style={{ height: l.height }}>
                  <Shape kind={l.kind} size={8} />
                  {l.label}
                </li>
              ))}
            </ul>

            <div ref={plotRef} className="cb:relative cb:mx-3" style={{ height: plotHeight }} onPointerLeave={() => setHover(null)}>
              {ticks.map((o) => (
                <span
                  key={o}
                  aria-hidden="true"
                  className={`cb:absolute cb:inset-y-0 cb:w-px ${o === 0 ? "cb:bg-claw" : "cb:bg-line"}`}
                  style={{ left: pct(o), opacity: o === 0 ? 0.7 : 1 }}
                />
              ))}
              {lanes.map((l, i) =>
                i === 0 ? null : <span key={l.kind} aria-hidden="true" className="cb:absolute cb:inset-x-0 cb:h-px cb:bg-line" style={{ top: l.top }} />,
              )}
              <ul aria-label="Dates in the next 30 days">
                {lanes.flatMap((l) =>
                  l.placed.map(({ e, stack }) => {
                    const top = l.top + LANE_PAD + 3 + stack * ROW;
                    const active = hover?.e === e;
                    return (
                      <li key={`${e.kind}-${e.subId}-${e.date}`} className="cb:absolute" style={{ left: pct(e.offset), top: top - 9 }}>
                        <button
                          type="button"
                          aria-label={describe(e)}
                          onClick={() => onOpen(e.subId)}
                          onPointerEnter={() => setHover({ e, top })}
                          onFocus={() => setHover({ e, top })}
                          onBlur={() => setHover(null)}
                          className="cb:focus-ring cb:-ml-3 cb:grid cb:size-6 cb:place-items-center cb:rounded-full"
                        >
                          <span
                            className={`cb:grid cb:place-items-center cb:rounded-full cb:transition-transform ${active ? "cb:scale-125" : ""}`}
                            style={{ boxShadow: "0 0 0 2px var(--card, #161920)" }}
                          >
                            <Shape kind={e.kind} size={11} />
                          </span>
                        </button>
                      </li>
                    );
                  }),
                )}
              </ul>
              {hover ? (
                <div
                  role="presentation"
                  className="cb:pointer-events-none cb:absolute cb:z-10 cb:w-max cb:max-w-[240px] cb:rounded-ctl cb:border cb:border-line cb:bg-raised cb:px-3 cb:py-2 cb:shadow-pop cb-fade-in"
                  style={{
                    left: pct(hover.e.offset),
                    top: hover.top + 14,
                    transform: `translateX(${hover.e.offset < 5 ? "-12px" : hover.e.offset > DAYS - 5 ? "calc(-100% + 12px)" : "-50%"})`,
                  }}
                >
                  <p className="cb:text-sm cb:font-semibold cb:text-strong">
                    {hover.e.kind === "proof" ? "Proof check" : money(hover.e.amountCents)}
                  </p>
                  <p className="cb:flex cb:items-center cb:gap-1.5 cb:text-xs cb:text-muted">
                    <span className={`cb:inline-block cb:h-0.5 cb:w-2.5 cb:rounded-full ${FILL[hover.e.kind]}`} aria-hidden="true" />
                    {hover.e.name} · {hover.e.kind === "renewal" ? "renews" : hover.e.kind === "cancel_by" ? "cancel by" : "from"} {longDay(hover.e.date)}
                  </p>
                </div>
              ) : null}
            </div>
          </div>

          <ul className="cb:flex cb:flex-wrap cb:gap-x-5 cb:gap-y-1 cb:border-t cb:border-line cb:pt-3 cb:text-[13px]">
            <li className="cb:text-muted">Next up:</li>
            {upcoming.map((e) => (
              <li key={`${e.kind}-${e.subId}`}>
                <button type="button" onClick={() => onOpen(e.subId)} className="cb:focus-ring cb:flex cb:items-center cb:gap-1.5 cb:rounded cb:text-ink cb:hover:text-strong">
                  <Shape kind={e.kind} size={8} />
                  <span className="cb:font-medium cb:text-strong">{e.name}</span>
                  <span className="cb:text-muted">
                    {e.kind === "renewal" ? "renews" : e.kind === "cancel_by" ? "cancel by" : "proof from"} {shortDay(e.date)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="cb:max-h-[300px] cb:overflow-auto">
          <table className="cb:text-[13px]">
            <thead className="cb:sticky cb:top-0 cb:bg-surface cb:text-xs cb:text-muted">
              <tr>
                <th className="cb:py-1.5 cb:pr-3 cb:font-medium">Date</th>
                <th className="cb:py-1.5 cb:pr-3 cb:font-medium">What</th>
                <th className="cb:py-1.5 cb:pr-3 cb:font-medium">Item</th>
                <th className="cb:py-1.5 cb:text-right cb:font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {events.map((e) => (
                <tr key={`${e.kind}-${e.subId}-${e.date}`} className="cb:border-t cb:border-line">
                  <td className="cb:num cb:py-2 cb:pr-3 cb:whitespace-nowrap cb:text-ink">{longDay(e.date)}</td>
                  <td className="cb:py-2 cb:pr-3">
                    <span className="cb:flex cb:items-center cb:gap-1.5 cb:text-ink">
                      <Shape kind={e.kind} size={8} />
                      {TIMELINE_KINDS.find((k) => k.kind === e.kind)!.label}
                    </span>
                  </td>
                  <td className="cb:py-2 cb:pr-3">
                    <button type="button" onClick={() => onOpen(e.subId)} className="cb:focus-ring cb:rounded cb:font-medium cb:text-strong cb:hover:underline">
                      {e.name}
                    </button>
                  </td>
                  <td className="cb:num cb:py-2 cb:text-right cb:text-ink">{e.kind === "proof" ? "—" : money(e.amountCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
