import { useEffect, useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { errorText, type ClawbackApi, type DecideAction, type Details, type Household } from "./api.js";
import { Icon, MemberAvatar, Monogram, OwnerChip, Pill, StatusPill } from "./bits.js";
import { actionsFor, CADENCE_UNIT, historyWho, longDay, money, shortDay, type PageAction } from "./model.js";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "./shadcn/select.js";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "./shadcn/sheet.js";

// The detail drawer: what ClawBack saw, why it thinks so, what happened, and
// the decisions the family can take from here.

const CONFIDENCE_TONE = { high: "good", medium: "warn", low: "neutral" } as const;
const NAME_SOURCE: Record<string, string> = {
  dictionary: "Known service",
  descriptor: "Named from the statement line",
  "ai-checked": "Named by the agent, checked against the statement line",
  user: "Named by the family",
};

function Block({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="cb:flex cb:flex-col cb:gap-2.5">
      <div className="cb:flex cb:items-baseline cb:justify-between cb:gap-3">
        <h3 className="cb:text-[13px] cb:font-semibold cb:text-strong">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

function PriceHistory({ evidence }: { evidence: Details["evidence"] }) {
  const pts = useMemo(() => [...evidence].sort((a, b) => a.date.localeCompare(b.date)), [evidence]);
  const [hover, setHover] = useState<number | null>(null);
  if (pts.length < 2) return null;
  const W = 440;
  const H = 120;
  const pad = { l: 8, r: 8, t: 22, b: 22 };
  const t0 = Date.parse(pts[0]!.date);
  const t1 = Date.parse(pts[pts.length - 1]!.date);
  const lo = Math.min(...pts.map((p) => p.amountCents));
  const hi = Math.max(...pts.map((p) => p.amountCents));
  const flat = lo === hi;
  const x = (d: string) => pad.l + ((Date.parse(d) - t0) / Math.max(1, t1 - t0)) * (W - pad.l - pad.r);
  const y = (c: number) => (flat ? (H - pad.b + pad.t) / 2 : pad.t + (1 - (c - lo) / (hi - lo)) * (H - pad.t - pad.b));
  // A price holds until the next charge, so the line steps rather than slopes.
  const path = pts
    .map((p, i) => (i ? `H${x(p.date).toFixed(1)}V${y(p.amountCents).toFixed(1)}` : `M${x(p.date).toFixed(1)},${y(p.amountCents).toFixed(1)}`))
    .join("");
  const first = pts[0]!;
  const last = pts[pts.length - 1]!;
  const changed = first.amountCents !== last.amountCents;

  const onMove = (e: ReactPointerEvent<SVGRectElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    let best = 0;
    pts.forEach((p, i) => {
      if (Math.abs(x(p.date) - px) < Math.abs(x(pts[best]!.date) - px)) best = i;
    });
    setHover(best);
  };
  const hp = hover !== null ? pts[hover]! : null;

  return (
    <Block
      title="Price over time"
      aside={
        <span className="cb:text-xs cb:text-muted">
          {changed ? `${money(first.amountCents)} → ${money(last.amountCents)}` : `Steady at ${money(last.amountCents)}`}
        </span>
      }
    >
      <figure className="cb:relative cb:rounded-ctl cb:border cb:border-line cb:bg-raised cb:p-2">
        <svg viewBox={`0 0 ${W} ${H}`} className="cb:h-auto cb:w-full" role="img" aria-label={`Charges from ${longDay(first.date)} to ${longDay(last.date)}, ${changed ? `from ${money(first.amountCents)} to ${money(last.amountCents)}` : `always ${money(last.amountCents)}`}. Every charge is listed in the table below.`}>
          <line x1={pad.l} x2={W - pad.r} y1={H - pad.b + 6} y2={H - pad.b + 6} stroke="var(--border, #262a35)" strokeWidth="1" />
          {hp ? <line x1={x(hp.date)} x2={x(hp.date)} y1={pad.t - 6} y2={H - pad.b + 6} stroke="var(--muted, #8b8b94)" strokeWidth="1" opacity="0.5" /> : null}
          <path d={path} fill="none" stroke="var(--clawback-k1)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          {pts.map((p, i) => (
            <circle key={`${p.date}-${i}`} cx={x(p.date)} cy={y(p.amountCents)} r={hover === i ? 5.5 : 4} fill="var(--clawback-k1)" stroke="var(--bg-elevated, #191c24)" strokeWidth="2" />
          ))}
          <text x={x(first.date)} y={y(first.amountCents) - 10} fontSize="11" fill="var(--muted, #8b8b94)" textAnchor="start">
            {money(first.amountCents)}
          </text>
          {changed ? (
            <text x={x(last.date)} y={y(last.amountCents) - 10} fontSize="11" fontWeight="600" fill="var(--text-strong, #f4f4f5)" textAnchor="end">
              {money(last.amountCents)}
            </text>
          ) : null}
          <text x={pad.l} y={H - 2} fontSize="11" fill="var(--muted, #8b8b94)">
            {shortDay(first.date)}
          </text>
          <text x={W - pad.r} y={H - 2} fontSize="11" fill="var(--muted, #8b8b94)" textAnchor="end">
            {shortDay(last.date)}
          </text>
          <rect x="0" y="0" width={W} height={H} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
        </svg>
        {hp ? (
          <div
            className="cb:pointer-events-none cb:absolute cb:top-1 cb:rounded-md cb:border cb:border-line cb:bg-surface cb:px-2 cb:py-1 cb:text-xs cb:shadow-pop"
            style={{ left: `${(x(hp.date) / W) * 100}%`, transform: `translateX(${hover === 0 ? "0" : hover === pts.length - 1 ? "-100%" : "-50%"})` }}
          >
            <span className="cb:font-semibold cb:text-strong">{money(hp.amountCents)}</span> <span className="cb:text-muted">· {longDay(hp.date)}</span>
          </div>
        ) : null}
      </figure>
    </Block>
  );
}

function Actions({
  details,
  household,
  busy,
  onDecide,
  onOwner,
}: {
  details: Details;
  household: Household | null;
  busy: boolean;
  onDecide: (action: DecideAction, assignee?: string) => void;
  onOwner: (owner: string) => void;
}) {
  const actions = actionsFor(details);
  const members = household?.members ?? [];
  const [assigning, setAssigning] = useState<PageAction | null>(null);
  const [assignee, setAssignee] = useState<string>(household?.actingAs ?? (details.ownerId !== "everyone" ? details.ownerId : null) ?? members[0]?.id ?? "");
  useEffect(() => setAssigning(null), [details.id, details.status]);
  const closed = details.status === "cancelled_verified" || details.status === "ended";
  const ownerId = useId();
  const assigneeId = useId();

  return (
    <div className="cb:flex cb:flex-col cb:gap-3 cb:rounded-card cb:border cb:border-line cb:bg-raised cb:p-3.5">
      {!closed ? (
        <div className="cb:flex cb:flex-wrap cb:items-center cb:gap-2 cb:text-[13px] cb:text-ink">
          <label htmlFor={ownerId} className="cb:font-medium">
            Whose is it?
          </label>
          <Select value={details.ownerId ?? ""} disabled={busy} onValueChange={(v) => v && v !== details.ownerId && onOwner(v)}>
            <SelectTrigger id={ownerId} className="cb:min-w-[168px]">
              <SelectValue placeholder="Choose someone…" />
            </SelectTrigger>
            <SelectContent>
              {members.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  <MemberAvatar id={m.id} name={m.name} className="cb:bg-subtle" />
                  {m.name}
                </SelectItem>
              ))}
              <SelectSeparator />
              <SelectItem value="everyone">
                <MemberAvatar id="everyone" name="The whole family" className="cb:bg-subtle" />
                The whole family
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
      ) : null}

      {actions.length ? (
        assigning ? (
          <div className="cb:flex cb:flex-wrap cb:items-center cb:gap-2 cb-pop-in">
            <label htmlFor={assigneeId} className="cb:text-[13px] cb:font-medium cb:text-ink">
              Who will cancel it?
            </label>
            <Select value={assignee} onValueChange={setAssignee}>
              <SelectTrigger id={assigneeId} className="cb:min-w-[128px]">
                <SelectValue placeholder="Choose…" />
              </SelectTrigger>
              <SelectContent>
                {members.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    <MemberAvatar id={m.id} name={m.name} className="cb:bg-subtle" />
                    {m.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <button type="button" className="cb:btn cb:btn-primary cb:focus-ring" disabled={busy || !assignee} onClick={() => onDecide(assigning.action, assignee)}>
              Ask them
            </button>
            <button type="button" className="cb:btn cb:btn-quiet cb:focus-ring" onClick={() => setAssigning(null)}>
              Back
            </button>
          </div>
        ) : (
          <div className="cb:flex cb:flex-wrap cb:gap-2">
            {actions.map((a) => (
              <button
                key={a.action}
                type="button"
                disabled={busy}
                className={`cb:btn cb:focus-ring ${a.primary ? "cb:btn-primary" : ""}`}
                onClick={() => (a.needsAssignee ? setAssigning(a) : onDecide(a.action))}
              >
                {a.label}
              </button>
            ))}
          </div>
        )
      ) : (
        <p className="cb:flex cb:items-center cb:gap-2 cb:text-[13px] cb:text-muted">
          <Icon name="check" size={14} />
          Nothing left to do here.
        </p>
      )}
      <p className="cb:text-xs cb:text-muted">ClawBack never cancels anything itself. A person cancels; ClawBack reminds, records and checks the next statement.</p>
    </div>
  );
}

export function Drawer({
  api,
  subId,
  household,
  version,
  onClose,
  onChanged,
}: {
  api: ClawbackApi;
  subId: string | null;
  household: Household | null;
  version: number;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [details, setDetails] = useState<Details | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // While the sheet slides out, keep showing what it showed.
  const lastId = useRef<string | null>(null);
  if (subId) lastId.current = subId;
  const shownId = subId ?? lastId.current;

  useEffect(() => {
    if (!subId) return;
    let live = true;
    api.invoke("details", { subId }).then(
      (d) => live && (setDetails(d), setError(null)),
      (e: unknown) => live && setError(errorText(e)),
    );
    return () => {
      live = false;
    };
  }, [api, subId, version]);

  const asMember = household?.demoMode ? household.actingAs : null;
  const act = async (fn: () => Promise<{ note: string }>) => {
    setBusy(true);
    try {
      const r = await fn();
      api.notify(r.note, "info");
    } catch (e) {
      api.notify(errorText(e), "error");
    } finally {
      setBusy(false);
      onChanged();
    }
  };

  const d = details && details.id === shownId ? details : null;

  return (
    <Sheet open={Boolean(subId)} onOpenChange={(open) => !open && onClose()}>
      {/* Without details yet there is no description to point to. */}
      <SheetContent side="right" {...(d ? {} : { "aria-describedby": undefined })}>
        <header className="cb:flex cb:items-start cb:gap-3 cb:border-b cb:border-line cb:p-5">
          {d ? <Monogram name={d.name} size={48} /> : <span className="cb:size-12 cb:rounded-[12px] cb:bg-subtle" />}
          <div className="cb:min-w-0 cb:flex-1">
            <SheetTitle className="cb:truncate cb:text-strong">{d?.name ?? "Loading…"}</SheetTitle>
            {d ? (
              <SheetDescription>
                {money(d.amountCents)} per {CADENCE_UNIT[d.cadence]}
                {d.cadence !== "monthly" ? ` · ${money(d.monthlyCents)} a month` : ""} · {d.accountLabel}
              </SheetDescription>
            ) : null}
            {d ? (
              <div className="cb:mt-2 cb:flex cb:flex-wrap cb:gap-1.5">
                <StatusPill sub={d} household={household} />
                <OwnerChip ownerId={d.ownerId} household={household} />
              </div>
            ) : null}
          </div>
          <SheetClose className="cb:btn cb:btn-quiet cb:focus-ring cb:size-8 cb:p-0" aria-label="Close">
            <Icon name="x" />
          </SheetClose>
        </header>

        <div className="cb:flex cb:flex-1 cb:flex-col cb:gap-6 cb:overflow-y-auto cb:p-5">
          {error ? <p className="cb:rounded-ctl cb:bg-danger-subtle cb:p-3 cb:text-[13px] cb:text-danger">{error}</p> : null}
          {d ? (
            <>
              <Actions
                details={d}
                household={household}
                busy={busy}
                onDecide={(action, assignee) =>
                  void act(() => api.invoke("decide", { subId: d.id, action, ...(assignee ? { assignee } : {}), ...(asMember ? { asMember } : {}) }))
                }
                onOwner={(owner) => void act(() => api.invoke("set_owner", { subId: d.id, owner, ...(asMember ? { asMember } : {}) }))}
              />

              <Block
                title="Why ClawBack thinks so"
                aside={
                  <Pill tone={CONFIDENCE_TONE[d.confidence as keyof typeof CONFIDENCE_TONE] ?? "neutral"}>
                    {d.confidence[0]?.toUpperCase()}
                    {d.confidence.slice(1)} confidence
                  </Pill>
                }
              >
                <p className="cb:text-[13px] cb:text-ink">{d.ruleText}</p>
                <p className="cb:text-xs cb:text-muted">{NAME_SOURCE[d.nameSource] ?? d.nameSource}</p>
              </Block>

              <PriceHistory evidence={d.evidence} />

              <Block title="Statement lines" aside={<span className="cb:text-xs cb:text-muted">{d.evidence.length}</span>}>
                {d.evidence.length ? (
                  <div className="cb:overflow-x-auto cb:rounded-ctl cb:border cb:border-line">
                    <table className="cb:text-[12.5px]">
                      <thead className="cb:bg-raised cb:text-xs cb:text-muted">
                        <tr>
                          <th className="cb:px-3 cb:py-2 cb:font-medium">Date</th>
                          <th className="cb:px-3 cb:py-2 cb:font-medium">Statement line</th>
                          <th className="cb:px-3 cb:py-2 cb:text-right cb:font-medium">Amount</th>
                          <th className="cb:px-3 cb:py-2 cb:font-medium">Source</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...d.evidence].reverse().map((e, i) => (
                          <tr key={`${e.file}-${e.line}-${i}`} className="cb:border-t cb:border-line">
                            <td className="cb:num cb:px-3 cb:py-2 cb:whitespace-nowrap">{shortDay(e.date)}</td>
                            <td className="cb:max-w-[200px] cb:truncate cb:px-3 cb:py-2 cb:font-mono cb:text-[11.5px] cb:text-strong" title={e.descriptor}>
                              {e.descriptor}
                            </td>
                            <td className="cb:num cb:px-3 cb:py-2 cb:text-right cb:whitespace-nowrap">{money(e.amountCents)}</td>
                            <td className="cb:max-w-[132px] cb:truncate cb:px-3 cb:py-2 cb:whitespace-nowrap cb:text-muted" title={`${e.file}, line ${e.line}`} dir="rtl">
                              <bdi>
                                {e.file.split("/").pop()}:{e.line}
                              </bdi>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="cb:text-[13px] cb:text-muted">Logged in the chat; no statement line yet.</p>
                )}
              </Block>

              <Block title="History">
                {d.history.length ? (
                  <ol className="cb:relative cb:flex cb:flex-col cb:gap-3 cb:border-l cb:border-line cb:pl-4">
                    {[...d.history].reverse().map((h, i) => (
                      <li key={`${h.at}-${i}`} className="cb:relative">
                        <span className="cb:absolute cb:top-1.5 cb:-left-[21px] cb:size-2.5 cb:rounded-full cb:border-2 cb:border-surface cb:bg-line-strong" aria-hidden="true" />
                        <p className="cb:text-[13px] cb:text-ink">{h.note}</p>
                        <p className="cb:text-xs cb:text-muted">
                          {longDay(h.day)} · {historyWho(household, h)}
                        </p>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="cb:text-[13px] cb:text-muted">Nothing has happened yet.</p>
                )}
              </Block>
            </>
          ) : !error ? (
            <p className="cb:text-[13px] cb:text-muted">Loading…</p>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
