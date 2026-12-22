import type { Overview } from "./api.js";
import { Icon, useAnimatedNumber, useRose } from "./bits.js";
import { money, moneyRound, needsYou } from "./model.js";

// The header strip: the clawed-back hero figure and three stat tiles.

function list(names: string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function Tile({ label, value, unit, sub }: { label: string; value: string; unit?: string; sub: string }) {
  return (
    <div className="cb:card cb:flex cb:min-w-0 cb:flex-col cb:gap-1 cb:p-4">
      <p className="cb:text-[13px] cb:font-medium cb:text-muted">{label}</p>
      <p className="cb:flex cb:items-baseline cb:gap-1 cb:text-[26px] cb:font-semibold cb:leading-tight cb:tracking-tight cb:text-strong">
        {value}
        {unit ? <span className="cb:text-sm cb:font-medium cb:text-muted">{unit}</span> : null}
      </p>
      <p className="cb:text-[13px] cb:text-muted">{sub}</p>
    </div>
  );
}

export function Kpis({ overview }: { overview: Overview }) {
  const t = overview.totals;
  const clawed = useAnimatedNumber(t.clawedBackYearlyCents);
  const rose = useRose(t.clawedBackYearlyCents);
  const verified = overview.clawedBack.filter((c) => !c.avoided).map((c) => c.name);
  const avoided = overview.clawedBack.filter((c) => c.avoided).map((c) => c.name);
  // Items, not questions: one with no owner that also needs a decision counts once.
  const waiting = overview.subscriptions.filter(needsYou).length;

  return (
    <section aria-label="Totals" className="cb:grid cb:gap-3 cb:lg:grid-cols-12">
      <div className={`cb:card cb:relative cb:overflow-hidden cb:p-5 cb:lg:col-span-5 ${rose ? "cb-glow" : ""}`}>
        <div className="cb-garland cb:absolute cb:inset-x-0 cb:top-0 cb:h-2.5" aria-hidden="true" />
        <p className="cb:flex cb:items-center cb:gap-2 cb:text-[13px] cb:font-semibold cb:text-claw">
          <Icon name="sparkle" size={14} />
          Clawed back
        </p>
        <p className="cb:mt-1 cb:flex cb:items-baseline cb:gap-1.5 cb:text-strong" aria-live="polite">
          <span className="cb:text-[52px] cb:font-semibold cb:leading-none cb:tracking-tight">{moneyRound(clawed)}</span>
          <span className="cb:text-base cb:font-medium cb:text-muted">a year</span>
        </p>
        <p className="cb:mt-3 cb:max-w-[44ch] cb:text-[13px] cb:text-muted">
          {verified.length || avoided.length ? (
            <>
              {verified.length ? <>Proven by the statements: {list(verified)}. </> : null}
              {avoided.length ? <>Trial{avoided.length > 1 ? "s" : ""} stopped in time: {list(avoided)}.</> : null}
            </>
          ) : (
            "Counts only once a later statement proves the charge stopped."
          )}
        </p>
      </div>

      <div className="cb:grid cb:grid-cols-2 cb:gap-3 cb:sm:grid-cols-3 cb:lg:col-span-7 cb:[&>*:last-child]:col-span-2 cb:sm:[&>*:last-child]:col-span-1">
        <Tile
          label="Paying for"
          value={money(t.monthlyCents)}
          unit="/mo"
          sub={`${moneyRound(t.yearlyCents)} a year · ${t.payingCount} subscription${t.payingCount === 1 ? "" : "s"}`}
        />
        <Tile
          label="Leaks found"
          value={moneyRound(t.leaksYearlyCents)}
          unit="/yr"
          sub={overview.leaks.length ? `${overview.leaks.length} item${overview.leaks.length === 1 ? "" : "s"} worth a look` : "Nothing leaking right now"}
        />
        <Tile
          label="Waiting on the family"
          value={String(waiting)}
          sub={waiting ? `${t.needOwner} without an owner · ${t.needDecision} need a decision` : "All answered"}
        />
      </div>
    </section>
  );
}
