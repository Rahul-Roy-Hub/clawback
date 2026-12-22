import type { DecideAction, Household, Overview, SubView } from "./api.js";
import { Icon, MemberAvatar, Monogram, OwnerChip, SectionTitle, StatusPill } from "./bits.js";
import {
  actionsFor,
  applyFilters,
  CADENCE_UNIT,
  FLAG_LABEL,
  longDay,
  money,
  needsYou,
  nextDate,
  SORTS,
  STATUS_FILTERS,
  type Filters,
} from "./model.js";
import { cn } from "./shadcn/cn.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "./shadcn/dropdown-menu.js";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./shadcn/select.js";

// The subscription cards with one row of filters above them. Each card opens
// the detail drawer, and its ⋯ menu takes the common decisions in place.

export type CardActions = {
  decide: (subId: string, action: DecideAction, assignee?: string) => void;
  setOwner: (subId: string, owner: string) => void;
};

function nextLine(s: SubView, today: string | undefined): string | null {
  const d = nextDate(s);
  if (s.status === "maybe_stopped") return s.lastCharge ? `Last charged ${longDay(s.lastCharge)}` : null;
  if (!d) return s.status === "cancelled_verified" && s.verifiedOn ? `Verified ${longDay(s.verifiedOn)}` : null;
  if (s.status === "cancelled_unverified") return `Proof from ${longDay(d)}`;
  if (s.status === "trial" || (s.status === "cancel_claimed" && s.cancelBy)) return `Cancel by ${longDay(d)}`;
  if (today && d < today) return `Charge was due ${longDay(d)}`;
  return `Next charge ${longDay(d)}`;
}

function CardMenu({ sub, household, actions, busy, onOpen }: { sub: SubView; household: Household | null; actions: CardActions; busy: boolean; onOpen: () => void }) {
  const members = household?.members ?? [];
  const closed = sub.status === "cancelled_verified" || sub.status === "ended";
  const decisions = actionsFor(sub);
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          disabled={busy}
          aria-label={`More for ${sub.name}`}
          className="cb:btn cb:btn-quiet cb:focus-ring cb:absolute cb:right-2.5 cb:bottom-2.5 cb:size-7 cb:min-h-0 cb:p-0 cb:transition-[translate,background-color,color] cb:group-hover/card:-translate-y-px cb:data-[state=open]:bg-hover cb:data-[state=open]:text-strong"
        >
          <Icon name="more" size={15} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="cb:w-60">
        <DropdownMenuLabel className="cb:truncate cb:text-strong">{sub.name}</DropdownMenuLabel>
        <DropdownMenuItem onSelect={onOpen}>
          <Icon name="file" size={14} className="cb:text-muted" />
          Details and statement lines
        </DropdownMenuItem>
        {!closed && members.length ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Whose is it?</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={sub.ownerId ?? ""} onValueChange={(owner) => owner && owner !== sub.ownerId && actions.setOwner(sub.id, owner)}>
              {[...members.map((m) => ({ id: m.id, name: m.name })), { id: "everyone", name: "The whole family" }].map((m) => (
                <DropdownMenuRadioItem key={m.id} value={m.id}>
                  <MemberAvatar id={m.id} name={m.name} className="cb:bg-subtle" />
                  {m.name}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </>
        ) : null}
        {decisions.length ? (
          <>
            <DropdownMenuSeparator />
            {decisions.map((a) =>
              a.needsAssignee && members.length ? (
                <DropdownMenuSub key={a.action}>
                  <DropdownMenuSubTrigger className={a.primary ? "cb:font-semibold cb:text-strong" : undefined}>{a.label}</DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="cb:w-48">
                    <DropdownMenuLabel>Who will cancel it?</DropdownMenuLabel>
                    {members.map((m) => (
                      <DropdownMenuItem key={m.id} onSelect={() => actions.decide(sub.id, a.action, m.id)}>
                        <MemberAvatar id={m.id} name={m.name} className="cb:bg-subtle" />
                        {m.name}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              ) : (
                <DropdownMenuItem key={a.action} className={a.primary ? "cb:font-semibold cb:text-strong" : undefined} onSelect={() => actions.decide(sub.id, a.action)}>
                  {a.label}
                </DropdownMenuItem>
              ),
            )}
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Card({
  sub,
  household,
  leak,
  onOpen,
  actions,
  busy,
}: {
  sub: SubView;
  household: Household | null;
  leak: boolean;
  onOpen: () => void;
  actions?: CardActions;
  busy: boolean;
}) {
  const next = nextLine(sub, household?.today);
  const closed = sub.status === "cancelled_verified" || sub.status === "ended";
  return (
    <li className="cb:group/card cb:relative cb:min-w-0">
      <button
        type="button"
        onClick={onOpen}
        className={`cb:card cb:focus-ring cb:relative cb:flex cb:h-full cb:w-full cb:flex-col cb:gap-3 cb:p-4 cb:text-left cb:transition-[border-color,translate] cb:group-hover/card:-translate-y-px cb:group-hover/card:border-line-strong ${
          closed ? "cb:opacity-75" : ""
        }`}
      >
        {leak ? <span className="cb:absolute cb:inset-y-3 cb:left-0 cb:w-[3px] cb:rounded-r-full cb:bg-claw" aria-hidden="true" /> : null}
        <span className="cb:flex cb:w-full cb:items-start cb:gap-3">
          <Monogram name={sub.name} accent={leak} />
          <span className="cb:min-w-0 cb:flex-1">
            <span className="cb:block cb:truncate cb:font-semibold cb:text-strong">{sub.name}</span>
            <span className="cb:block cb:truncate cb:text-xs cb:text-muted">{sub.accountLabel}</span>
          </span>
          <span className="cb:shrink-0 cb:text-right">
            <span className="cb:num cb:block cb:font-semibold cb:text-strong">{money(sub.amountCents)}</span>
            <span className="cb:block cb:text-xs cb:text-muted">
              {sub.cadence === "monthly" ? "a month" : `per ${CADENCE_UNIT[sub.cadence]}`}
              {sub.cadence !== "monthly" ? ` · ${money(sub.monthlyCents)}/mo` : ""}
            </span>
          </span>
        </span>

        <span className="cb:flex cb:flex-wrap cb:items-center cb:gap-1.5">
          <StatusPill sub={sub} household={household} />
          <OwnerChip ownerId={sub.ownerId} household={household} />
        </span>

        {sub.flags.length ? (
          <span className="cb:flex cb:flex-wrap cb:gap-1.5">
            {sub.flags.map((f) => (
              <span key={f} className="cb:inline-flex cb:items-center cb:gap-1 cb:rounded-md cb:border cb:border-line cb:px-1.5 cb:py-px cb:text-[11px] cb:font-medium cb:text-ink">
                {f === "price_up" ? <Icon name="arrowUp" size={11} /> : f === "duplicate" ? <Icon name="copy" size={11} /> : null}
                {FLAG_LABEL[f] ?? f}
              </span>
            ))}
          </span>
        ) : null}

        <span className={cn("cb:mt-auto cb:flex cb:min-h-[26px] cb:items-center cb:gap-1.5 cb:border-t cb:border-line cb:pt-2.5 cb:text-xs cb:text-muted", actions && "cb:pr-8")}>
          {next ? (
            <>
              <Icon name="calendar" size={13} />
              {next}
            </>
          ) : (
            "Nothing coming up"
          )}
        </span>
      </button>
      {actions ? <CardMenu sub={sub} household={household} actions={actions} busy={busy} onOpen={onOpen} /> : null}
    </li>
  );
}

function FilterSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  const on = value !== "all" && label !== "Sort";
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger size="sm" className={cn("cb:gap-1.5 cb:font-normal cb:shadow-none", on && "cb:border-claw/60 cb:bg-claw-subtle cb:hover:bg-claw-subtle")}>
        <span className="cb:text-muted">{label}</span>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function Subscriptions({
  overview,
  filters,
  setFilters,
  onOpen,
  actions,
  busy = false,
}: {
  overview: Overview;
  filters: Filters;
  setFilters: (f: Filters) => void;
  onOpen: (subId: string) => void;
  actions?: CardActions;
  busy?: boolean;
}) {
  const h = overview.household;
  const list = applyFilters([...overview.subscriptions], filters);
  const leakIds = new Set(overview.leaks.map((l) => l.subId));
  const flagsPresent = [...new Set(overview.subscriptions.flatMap((s) => s.flags))];
  const waiting = overview.subscriptions.filter(needsYou).length;
  const set = (patch: Partial<Filters>) => setFilters({ ...filters, ...patch });

  return (
    <section className="cb:flex cb:flex-col cb:gap-3" aria-labelledby="cb-subs-title">
      <SectionTitle
        title="Subscriptions"
        hint={`${overview.totals.foundCount} found in your statements${waiting ? ` · ${waiting} waiting on someone` : ""}`}
      >
        {waiting && filters.status !== "needs_you" ? (
          <button type="button" className="cb:btn cb:focus-ring" onClick={() => set({ status: "needs_you" })}>
            <Icon name="help" size={14} />
            Show what needs you
          </button>
        ) : null}
      </SectionTitle>

      <div className="cb:flex cb:flex-wrap cb:items-center cb:gap-2" role="group" aria-label="Filters">
        <FilterSelect
          label="Owner"
          value={filters.owner}
          onChange={(v) => set({ owner: v })}
          options={[
            { value: "all", label: "Anyone" },
            ...(h?.members ?? []).map((m) => ({ value: m.id, label: m.name })),
            { value: "everyone", label: "The whole family" },
            { value: "none", label: "No owner yet" },
          ]}
        />
        <FilterSelect label="Status" value={filters.status} onChange={(v) => set({ status: v as Filters["status"] })} options={STATUS_FILTERS} />
        <FilterSelect
          label="Flag"
          value={filters.flag}
          onChange={(v) => set({ flag: v })}
          options={[{ value: "all", label: "Any" }, ...flagsPresent.map((f) => ({ value: f, label: FLAG_LABEL[f] ?? f }))]}
        />
        <FilterSelect label="Sort" value={filters.sort} onChange={(v) => set({ sort: v as Filters["sort"] })} options={SORTS} />
        <span className="cb:text-xs cb:text-muted" aria-live="polite">
          {list.length} shown
        </span>
        {filters.owner !== "all" || filters.status !== "all" || filters.flag !== "all" ? (
          <button type="button" className="cb:btn cb:btn-quiet cb:focus-ring" onClick={() => setFilters({ ...filters, owner: "all", status: "all", flag: "all" })}>
            Clear filters
          </button>
        ) : null}
      </div>

      {list.length === 0 ? (
        <p className="cb:card cb:px-4 cb:py-8 cb:text-center cb:text-[13px] cb:text-muted">Nothing matches these filters.</p>
      ) : (
        <ul className="cb:grid cb:grid-cols-[repeat(auto-fill,minmax(270px,1fr))] cb:gap-3">
          {list.map((s) => (
            <Card key={s.id} sub={s} household={h} leak={leakIds.has(s.id)} onOpen={() => onOpen(s.id)} actions={actions} busy={busy} />
          ))}
        </ul>
      )}
    </section>
  );
}
