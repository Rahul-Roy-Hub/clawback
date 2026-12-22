import { useState } from "react";
import { errorText, type ClawbackApi, type Household, type OpInput } from "./api.js";
import { Icon } from "./bits.js";
import { addDays, longDay } from "./model.js";
import { Confirmed } from "./Confirmed.js";

// Demo controls, shown only in demo mode: load the fictional household, move
// the demo clock, bring in January's statements, start again.

export function DemoBar({ api, household, onChanged }: { api: ClawbackApi; household: Household; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const run = async (input: OpInput<"demo">) => {
    setBusy(true);
    try {
      const r = await api.invoke("demo", input);
      api.notify(r.note, "info");
    } catch (e) {
      api.notify(errorText(e), "error");
    } finally {
      setBusy(false);
      onChanged();
    }
  };
  const today = household.today;

  return (
    <div className="cb:flex cb:flex-wrap cb:items-center cb:gap-2 cb:rounded-card cb:border cb:border-dashed cb:border-line-strong cb:px-3 cb:py-2" role="group" aria-label="Demo controls">
      <span className="cb:pill cb:bg-claw-subtle cb:text-claw">
        <Icon name="sparkle" size={12} />
        Demo · fictional sample data
      </span>
      <span className="cb:flex cb:items-center cb:gap-1 cb:text-[13px] cb:text-ink">
        <Icon name="calendar" size={14} className="cb:text-muted" />
        <span className="cb:sr-only">Demo date</span>
        <input
          type="date"
          className="cb:field cb:focus-ring cb:py-1"
          value={today}
          min={today}
          disabled={busy}
          onChange={(e) => e.target.value && e.target.value > today && void run({ action: "today", day: e.target.value })}
          aria-label={`Demo date, now ${longDay(today)}`}
        />
        <button type="button" className="cb:btn cb:focus-ring" disabled={busy} onClick={() => void run({ action: "next_day" })} title={`Go to ${longDay(addDays(today, 1))}`}>
          Next day
          <Icon name="chevronRight" size={14} />
        </button>
      </span>
      <button type="button" className="cb:btn cb:focus-ring" disabled={busy} onClick={() => void run({ action: "january" })}>
        Import January statements
      </button>
      <span className="cb:ml-auto cb:flex cb:gap-2">
        <Confirmed
          title="Reload the sample household?"
          body="Every sample statement is imported again. Decisions made so far are lost."
          action="Reload sample"
          disabled={busy}
          onConfirm={() => void run({ action: "load" })}
        >
          Reload sample
        </Confirmed>
        <Confirmed
          title="Erase everything ClawBack stored?"
          body="The household, its statements and every decision are removed. You can load the sample again afterwards."
          action="Erase it"
          disabled={busy}
          onConfirm={() => void run({ action: "reset" })}
        >
          Reset
        </Confirmed>
      </span>
    </div>
  );
}
