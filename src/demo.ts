import {
  createHousehold,
  importStatement,
  setupHousehold,
  type ImportSummary,
} from "./engine/ledger.js";
import type { Account, Household, IsoDate, Member, Settings, Subscription } from "./engine/types.js";

// Loads the fictional sample household. File reading is passed in, so this runs
// in tests, in the plugin backend and in the CLI alike.

export interface SampleManifest {
  members: Member[];
  accounts: Account[];
  settings: Partial<Settings>;
  statements: { file: string; accountId: string }[];
  january: { file: string; accountId: string }[];
  demoStartDay: IsoDate;
}

export function loadSampleHousehold(
  manifest: SampleManifest,
  readFile: (relPath: string) => string,
  now: Date = new Date(),
): { household: Household; summaries: ImportSummary[] } {
  let h = createHousehold({ settings: { ...manifest.settings, demoMode: true, demoToday: manifest.demoStartDay } });
  h = setupHousehold(h, { members: manifest.members, accounts: manifest.accounts });
  const summaries: ImportSummary[] = [];
  for (const st of manifest.statements) {
    const r = importStatement(h, { text: readFile(st.file), fileName: st.file.split("/").pop()!, accountId: st.accountId, now });
    h = r.household;
    summaries.push(r.summary);
  }
  return { household: h, summaries };
}

/** A compact, order-independent view of what was found: what the golden tests compare. */
export function projection(h: Household): ProjectedSub[] {
  return h.subscriptions
    .map((s) => project(s))
    .sort((a, b) => `${a.account}|${a.merchant}|${a.amountCents}`.localeCompare(`${b.account}|${b.merchant}|${b.amountCents}`));
}

export interface ProjectedSub {
  account: string | null;
  merchant: string;
  name: string;
  cadence: string;
  amountCents: number;
  status: string;
  owner: string | null;
  flags: string[];
}

function project(s: Subscription): ProjectedSub {
  return {
    account: s.accountId,
    merchant: s.merchantKey,
    name: s.displayName,
    cadence: s.cadence,
    amountCents: s.amountCents,
    status: s.status,
    owner: s.ownerId,
    flags: [...new Set(s.flags.map((f) => f.type))].sort(),
  };
}
