import { useCallback, useEffect, useId, useRef, useState } from "react";
import { errorText, type ClawbackApi, type OpInput, type Overview, type StatusResult } from "./api.js";
import { ClawMark, Icon, MemberAvatar } from "./bits.js";
import { DemoBar } from "./DemoBar.js";
import { Drawer } from "./Drawer.js";
import { ImportDialog } from "./ImportDialog.js";
import { Kpis } from "./Kpis.js";
import { Leaks } from "./Leaks.js";
import { DEFAULT_FILTERS, longDay, type Filters } from "./model.js";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from "./shadcn/select.js";
import { Subscriptions, type CardActions } from "./Subscriptions.js";
import { Timeline } from "./Timeline.js";

// The ClawBack page. Everything it shows comes from ClawBack's operations;
// it refreshes whenever ClawBack reports a change (a tap in the family chat,
// the agent, another browser), so nobody has to reload.

// Radix Select items can't have an empty value, so "nobody" gets a name.
const AS_DASHBOARD = "__dashboard__";

function list(names: string[]): string {
  return names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export function Dashboard({ api }: { api: ClawbackApi }) {
  const [status, setStatus] = useState<StatusResult | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const actingId = useId();

  const inflight = useRef<Promise<void> | null>(null);
  const again = useRef(false);
  const load = useCallback(async () => {
    const st = await api.invoke("status", {});
    const ov = st.ready ? await api.invoke("overview", {}) : null;
    setStatus(st);
    setOverview(ov);
    setError(null);
    setVersion((v) => v + 1);
  }, [api]);

  // Coalesce bursts of change events into one refresh at a time.
  const refresh = useCallback((): Promise<void> => {
    if (inflight.current) {
      again.current = true;
      return inflight.current;
    }
    setRefreshing(true);
    const p = (async () => {
      do {
        again.current = false;
        try {
          await load();
        } catch (e) {
          setError(errorText(e));
        }
      } while (again.current);
    })().finally(() => {
      inflight.current = null;
      setRefreshing(false);
    });
    inflight.current = p;
    return p;
  }, [load]);

  useEffect(() => {
    void refresh();
    return api.onChanged(() => void refresh());
  }, [api, refresh]);

  const household = status?.household ?? null;
  const demo = Boolean(household?.demoMode && status?.demoAvailable);

  // Runs one operation, shows its note, and refreshes whatever happened.
  const run = async (fn: () => Promise<{ note: string }>) => {
    setBusy(true);
    try {
      const r = await fn();
      api.notify(r.note, "info");
    } catch (e) {
      api.notify(errorText(e), "error");
    } finally {
      setBusy(false);
      void refresh();
    }
  };
  const demoAction = (input: OpInput<"demo">) => run(() => api.invoke("demo", input));

  // The quick actions in each subscription card's menu.
  const asMember = household?.demoMode ? household.actingAs : null;
  const cardActions: CardActions = {
    decide: (subId, action, assignee) =>
      void run(() => api.invoke("decide", { subId, action, ...(assignee ? { assignee } : {}), ...(asMember ? { asMember } : {}) })),
    setOwner: (subId, owner) => void run(() => api.invoke("set_owner", { subId, owner, ...(asMember ? { asMember } : {}) })),
  };

  if (!status) {
    return (
      <div className="cb-root cb:mx-auto cb:w-full cb:max-w-[1180px] cb:px-4 cb:py-10 cb:sm:px-6">
        {error ? (
          <div className="cb:card cb:flex cb:flex-col cb:items-start cb:gap-3 cb:p-6">
            <p className="cb:font-semibold cb:text-strong">ClawBack couldn't load.</p>
            <p className="cb:text-[13px] cb:text-muted">{error}</p>
            <button type="button" className="cb:btn cb:focus-ring" onClick={() => void refresh()}>
              Try again
            </button>
          </div>
        ) : (
          <p className="cb:text-[13px] cb:text-muted">Loading ClawBack…</p>
        )}
      </div>
    );
  }

  if (!status.ready || !household) {
    return (
      <div className="cb-root cb:mx-auto cb:w-full cb:max-w-[1180px] cb:px-4 cb:py-10 cb:sm:px-6">
        <div className="cb:card cb:relative cb:mx-auto cb:flex cb:max-w-xl cb:flex-col cb:items-center cb:gap-4 cb:overflow-hidden cb:px-6 cb:py-10 cb:text-center">
          <div className="cb-garland cb:absolute cb:inset-x-0 cb:top-0 cb:h-2.5" aria-hidden="true" />
          <ClawMark size={48} />
          <div className="cb:flex cb:flex-col cb:gap-1.5">
            <h1 className="cb:text-xl cb:font-semibold cb:text-strong">ClawBack isn't set up yet</h1>
            <p className="cb:text-[13px] cb:text-muted">
              ClawBack finds the subscriptions your family forgot about, asks whose they are, and checks the next statement to prove each cancellation worked.
            </p>
          </div>
          <p className="cb:rounded-ctl cb:bg-subtle cb:px-3 cb:py-2 cb:text-[13px] cb:text-ink">
            In your family chat, ask the agent: <span className="cb:font-medium cb:text-strong">“Set up ClawBack for Maya, Sam and Leo.”</span>
          </p>
          {status.demoAvailable ? (
            <div className="cb:flex cb:flex-wrap cb:justify-center cb:gap-2">
              <button type="button" className="cb:btn cb:btn-primary cb:focus-ring" disabled={busy} onClick={() => void demoAction({ action: "load" })}>
                Load the sample household
              </button>
              <button type="button" className="cb:btn cb:focus-ring" disabled={busy} onClick={() => void demoAction({ action: "setup" })}>
                Start the story from day one
              </button>
            </div>
          ) : null}
          {error ? <p className="cb:text-[13px] cb:text-danger">{error}</p> : null}
        </div>
      </div>
    );
  }

  const names = household.members.map((m) => m.name);

  return (
    <div className="cb-root cb:mx-auto cb:flex cb:w-full cb:max-w-[1180px] cb:flex-col cb:gap-5 cb:px-4 cb:py-6 cb:sm:px-6">
      <header className="cb:flex cb:flex-wrap cb:items-center cb:gap-x-4 cb:gap-y-3">
        <ClawMark size={36} />
        <div className="cb:min-w-[220px] cb:flex-1">
          <h1 className="cb:text-[22px] cb:font-semibold cb:leading-tight cb:tracking-tight cb:text-strong">ClawBack</h1>
          <p className="cb:flex cb:flex-wrap cb:items-center cb:gap-x-2 cb:text-[13px] cb:text-muted">
            <span>{list(names)}</span>
            <span aria-hidden="true">·</span>
            <span>{longDay(household.today)}</span>
            <span aria-hidden="true">·</span>
            <span className="cb:inline-flex cb:items-center cb:gap-1" title="Updates as the family taps buttons in the chat">
              <span className={`cb:size-1.5 cb:rounded-full ${refreshing ? "cb:bg-warn" : "cb:bg-ok"}`} aria-hidden="true" />
              {household.chat ? `Live with the family chat` : "No family chat bound yet"}
            </span>
          </p>
        </div>
        {demo ? (
          <div className="cb:flex cb:items-center cb:gap-2 cb:text-[13px] cb:text-muted">
            <label htmlFor={actingId} className="cb:flex cb:items-center cb:gap-2">
              <Icon name="users" size={15} />
              Acting as
            </label>
            <Select
              value={household.actingAs ?? AS_DASHBOARD}
              disabled={busy}
              onValueChange={(v) => void demoAction({ action: "act_as", memberId: v === AS_DASHBOARD ? null : v })}
            >
              <SelectTrigger id={actingId} className="cb:min-w-[148px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end" className="cb:w-60">
                <SelectGroup>
                  <SelectLabel>Taps and decisions count as</SelectLabel>
                  {household.members.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      <MemberAvatar id={m.id} name={m.name} className="cb:bg-claw-subtle cb:text-claw" />
                      {m.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
                <SelectSeparator />
                <SelectItem value={AS_DASHBOARD}>
                  <MemberAvatar id="everyone" name="Dashboard" className="cb:bg-subtle" />
                  The dashboard
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
        ) : (
          <p className="cb:max-w-[34ch] cb:text-xs cb:text-muted">Changes made here show up in the family chat, marked “from the dashboard”.</p>
        )}
        <button type="button" className="cb:btn cb:btn-primary cb:focus-ring" onClick={() => setImporting(true)}>
          <Icon name="upload" size={15} />
          Import a statement
        </button>
      </header>

      {demo ? <DemoBar api={api} household={household} onChanged={() => void refresh()} /> : null}
      {error ? (
        <p className="cb:flex cb:items-center cb:gap-2 cb:rounded-ctl cb:bg-danger-subtle cb:px-3 cb:py-2 cb:text-[13px] cb:text-danger">
          <Icon name="alert" size={14} />
          {error}
        </p>
      ) : null}

      {overview ? (
        <div className={`cb:flex cb:flex-col cb:gap-5 cb:transition-opacity ${refreshing ? "cb:opacity-90" : ""}`}>
          <Kpis overview={overview} />
          {overview.totals.foundCount === 0 ? (
            <div className="cb:card cb:flex cb:flex-col cb:items-start cb:gap-3 cb:p-6">
              <p className="cb:font-semibold cb:text-strong">No statements yet</p>
              <p className="cb:max-w-[60ch] cb:text-[13px] cb:text-muted">
                Send a CSV export in the family chat, or import one here. ClawBack reads the transactions, finds what repeats, and asks the family about anything nobody claimed.
              </p>
              <button type="button" className="cb:btn cb:btn-primary cb:focus-ring" onClick={() => setImporting(true)}>
                <Icon name="upload" size={15} />
                Import a statement
              </button>
            </div>
          ) : (
            <>
              <div className="cb:grid cb:gap-5 cb:xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
                <Timeline overview={overview} onOpen={setOpenId} />
                <Leaks overview={overview} onOpen={setOpenId} />
              </div>
              <Subscriptions overview={overview} filters={filters} setFilters={setFilters} onOpen={setOpenId} actions={cardActions} busy={busy} />
            </>
          )}
          {overview.truncated ? <p className="cb:text-xs cb:text-muted">Showing the 100 largest subscriptions.</p> : null}
        </div>
      ) : null}

      <p className="cb:border-t cb:border-line cb:pt-4 cb:text-xs cb:text-muted">
        ClawBack reads statement exports only. It never logs in to a bank, never contacts a service and never moves money.
        {household.demoMode ? " The Rivera household is fictional sample data." : ""}
      </p>

      <Drawer api={api} subId={openId} household={household} version={version} onClose={() => setOpenId(null)} onChanged={() => void refresh()} />
      <ImportDialog api={api} household={household} open={importing} onClose={() => setImporting(false)} onChanged={() => void refresh()} />
    </div>
  );
}
