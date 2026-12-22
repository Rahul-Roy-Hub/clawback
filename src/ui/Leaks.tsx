import { useState } from "react";
import type { Overview } from "./api.js";
import { SectionTitle } from "./bits.js";
import { moneyRound } from "./model.js";

// Leaks as ranked horizontal bars, one hue, largest first, each labelled
// with its name, reason and yearly cost.

const SHOWN = 6;

export function Leaks({ overview, onOpen }: { overview: Overview; onOpen: (subId: string) => void }) {
  const [all, setAll] = useState(false);
  const leaks = [...overview.leaks].sort((a, b) => b.yearlyCents - a.yearlyCents);
  const max = Math.max(1, ...leaks.map((l) => l.yearlyCents));
  const rows = all ? leaks : leaks.slice(0, SHOWN);

  return (
    <section className="cb:card cb:flex cb:min-w-0 cb:flex-col cb:gap-4 cb:p-5" aria-labelledby="cb-leaks-title">
      <SectionTitle title="Where the leaks are" hint="Money going somewhere nobody chose, per year.">
        <span className="cb:text-sm cb:font-semibold cb:text-strong">{moneyRound(overview.totals.leaksYearlyCents)}/yr</span>
      </SectionTitle>
      {leaks.length === 0 ? (
        <p className="cb:rounded-ctl cb:bg-subtle cb:px-4 cb:py-6 cb:text-center cb:text-[13px] cb:text-muted">No leaks. Every subscription has an owner and a reason.</p>
      ) : (
        <ol className="cb:flex cb:flex-col cb:gap-1">
          {rows.map((l) => (
            <li key={`${l.subId}-${l.reason}`}>
              <button
                type="button"
                onClick={() => onOpen(l.subId)}
                aria-label={`${l.name}: ${l.reason}, ${moneyRound(l.yearlyCents)} a year`}
                className="cb:focus-ring cb:group cb:flex cb:w-full cb:flex-col cb:gap-1.5 cb:rounded-ctl cb:px-2 cb:py-2 cb:-mx-2 cb:hover:bg-hover"
              >
                <span className="cb:flex cb:w-full cb:items-baseline cb:justify-between cb:gap-3">
                  <span className="cb:min-w-0 cb:truncate">
                    <span className="cb:font-medium cb:text-strong">{l.name}</span>
                    <span className="cb:text-[13px] cb:text-muted"> · {l.reason}</span>
                  </span>
                  <span className="cb:num cb:shrink-0 cb:text-[13px] cb:font-semibold cb:text-strong">{moneyRound(l.yearlyCents)}</span>
                </span>
                <span className="cb:block cb:h-2 cb:w-full cb:rounded-full cb:bg-subtle" aria-hidden="true">
                  <span className="cb:block cb:h-2 cb:rounded-full cb:bg-claw cb:transition-[width] cb:duration-500" style={{ width: `${Math.max(2, (l.yearlyCents / max) * 100)}%` }} />
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
      {leaks.length > SHOWN ? (
        <button type="button" onClick={() => setAll(!all)} className="cb:btn cb:btn-quiet cb:self-start cb:-ml-2">
          {all ? "Show fewer" : `Show ${leaks.length - SHOWN} more`}
        </button>
      ) : null}
    </section>
  );
}
