import { useEffect, useId, useRef, useState, type DragEvent } from "react";
import { errorText, type ClawbackApi, type Household, type ImportResult } from "./api.js";
import { Icon, MemberAvatar } from "./bits.js";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "./shadcn/dialog.js";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "./shadcn/select.js";

// Drop a CSV or TSV export, pick the account, see what ClawBack made of it,
// including every row it set aside and why.

const MAX_CHARS = 750_000;
const NEW = "__new__";

export function ImportDialog({ api, household, open, onClose, onChanged }: { api: ClawbackApi; household: Household; open: boolean; onClose: () => void; onChanged: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const accountField = useId();
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [accountId, setAccountId] = useState<string>(household.accounts[0]?.id ?? NEW);
  const [label, setLabel] = useState("");
  const [owner, setOwner] = useState(household.members[0]?.id ?? "");
  const [shared, setShared] = useState(false);
  const [dayFirst, setDayFirst] = useState<boolean | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Each time it opens, start from a clean slate.
  useEffect(() => {
    if (!open) return;
    setFile(null);
    setResult(null);
    setError(null);
    setDayFirst(undefined);
  }, [open]);

  const take = async (f: File | undefined) => {
    setResult(null);
    setError(null);
    if (!f) return;
    if (!/\.(csv|tsv|txt)$/iu.test(f.name)) return setError("ClawBack reads CSV or TSV exports. Download one from your bank's website.");
    const text = await f.text();
    if (text.length > MAX_CHARS) return setError("That file is too big for one import. Export a shorter date range.");
    setFile({ name: f.name, text });
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    void take(e.dataTransfer.files[0]);
  };

  const submit = async (withDayFirst = dayFirst) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.invoke("upload_statement", {
        fileName: file.name,
        text: file.text,
        ...(accountId === NEW ? { account: { label: label.trim(), owner, shared } } : { accountId }),
        ...(withDayFirst !== undefined ? { dayFirst: withDayFirst } : {}),
      });
      setResult(r);
      if (r.ok) {
        api.notify(r.note || `Imported ${file.name}.`, "info");
        onChanged();
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const ready = file && (accountId !== NEW || (label.trim() && owner));

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="cb:flex cb:max-h-[90dvh] cb:max-w-[560px] cb:flex-col cb:overflow-hidden">
        <header className="cb:flex cb:items-start cb:justify-between cb:gap-3 cb:border-b cb:border-line cb:p-5">
          <div>
            <DialogTitle className="cb:text-strong">Import a statement</DialogTitle>
            <DialogDescription>A CSV or TSV export from your bank or card. It stays on this machine.</DialogDescription>
          </div>
          <DialogClose className="cb:btn cb:btn-quiet cb:focus-ring cb:size-8 cb:p-0" aria-label="Close">
            <Icon name="x" />
          </DialogClose>
        </header>

        <div className="cb:flex cb:flex-col cb:gap-4 cb:overflow-y-auto cb:p-5">
          <button
            type="button"
            onClick={() => input.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={onDrop}
            className={`cb:focus-ring cb:flex cb:flex-col cb:items-center cb:gap-2 cb:rounded-card cb:border-2 cb:border-dashed cb:px-4 cb:py-7 cb:text-center cb:transition-colors ${
              drag ? "cb:border-claw cb:bg-claw-subtle" : "cb:border-line-strong cb:hover:bg-hover"
            }`}
          >
            <span className="cb:grid cb:size-10 cb:place-items-center cb:rounded-full cb:bg-claw-subtle cb:text-claw">
              <Icon name={file ? "file" : "upload"} size={18} />
            </span>
            {file ? (
              <>
                <span className="cb:font-semibold cb:text-strong">{file.name}</span>
                <span className="cb:text-xs cb:text-muted">{file.text.split(/\r?\n/u).length} lines · choose another file</span>
              </>
            ) : (
              <>
                <span className="cb:font-semibold cb:text-strong">Drop a statement export here</span>
                <span className="cb:text-xs cb:text-muted">or click to choose a .csv or .tsv file</span>
              </>
            )}
          </button>
          <input ref={input} type="file" accept=".csv,.tsv,.txt,text/csv" className="cb:hidden" onChange={(e) => void take(e.target.files?.[0])} />

          <fieldset className="cb:flex cb:flex-col cb:gap-2.5">
            <legend className="cb:mb-2 cb:text-[13px] cb:font-semibold cb:text-strong">
              <label htmlFor={accountField}>Which account is it from?</label>
            </legend>
            <Select value={accountId} onValueChange={setAccountId}>
              <SelectTrigger id={accountField} className="cb:w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {household.accounts.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.label}
                  </SelectItem>
                ))}
                {household.accounts.length ? <SelectSeparator /> : null}
                <SelectItem value={NEW}>
                  <Icon name="plus" size={13} className="cb:text-claw" />A new account…
                </SelectItem>
              </SelectContent>
            </Select>
            {accountId === NEW ? (
              <div className="cb:grid cb:gap-2 cb:sm:grid-cols-[1fr_auto]">
                <input className="cb:field cb:focus-ring" placeholder="e.g. Sam's savings" value={label} onChange={(e) => setLabel(e.target.value)} aria-label="Account name" maxLength={60} />
                <Select value={owner} onValueChange={setOwner}>
                  <SelectTrigger aria-label="Account holder" className="cb:w-full cb:sm:w-auto cb:sm:min-w-[132px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent align="end">
                    {household.members.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        <MemberAvatar id={m.id} name={m.name} className="cb:bg-subtle" />
                        {m.name}'s
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <label className="cb:flex cb:items-center cb:gap-2 cb:text-[13px]">
                  <input type="checkbox" className="cb:size-4 cb:accent-claw" checked={shared} onChange={(e) => setShared(e.target.checked)} />
                  The whole family pays from it
                </label>
              </div>
            ) : null}
          </fieldset>

          {error ? <p className="cb:rounded-ctl cb:bg-danger-subtle cb:p-3 cb:text-[13px] cb:text-danger">{error}</p> : null}

          {result?.needsDateOrder ? (
            <div className="cb:flex cb:flex-col cb:gap-2 cb:rounded-ctl cb:bg-warn-subtle cb:p-3 cb:text-[13px]">
              <p className="cb:text-strong">{result.needsDateOrder}</p>
              <div className="cb:flex cb:gap-2">
                <button type="button" className="cb:btn cb:focus-ring" disabled={busy} onClick={() => (setDayFirst(false), void submit(false))}>
                  Month first (12/31)
                </button>
                <button type="button" className="cb:btn cb:focus-ring" disabled={busy} onClick={() => (setDayFirst(true), void submit(true))}>
                  Day first (31/12)
                </button>
              </div>
            </div>
          ) : null}

          {result?.ok ? (
            <div className="cb:flex cb:flex-col cb:gap-3 cb:rounded-ctl cb:border cb:border-line cb:bg-raised cb:p-4 cb-pop-in">
              <p className="cb:flex cb:items-center cb:gap-2 cb:font-semibold cb:text-strong">
                <span className="cb:grid cb:size-5 cb:place-items-center cb:rounded-full cb:bg-ok-subtle cb:text-ok">
                  <Icon name="check" size={12} />
                </span>
                {result.file} → {result.account}
              </p>
              <dl className="cb:grid cb:grid-cols-2 cb:gap-x-4 cb:gap-y-1 cb:text-[13px] cb:sm:grid-cols-4">
                {[
                  ["Rows read", result.rowsRead],
                  ["New rows", result.added],
                  ["Already seen", result.duplicates],
                  ["New subscriptions", result.newSubscriptions],
                ].map(([k, v]) => (
                  <div key={k as string}>
                    <dt className="cb:text-xs cb:text-muted">{k}</dt>
                    <dd className="cb:num cb:text-base cb:font-semibold cb:text-strong">{v}</dd>
                  </div>
                ))}
              </dl>
              {result.rejectedRows?.length ? (
                <details className="cb:text-[13px]">
                  <summary className="cb:cursor-pointer cb:font-medium cb:text-ink">
                    {result.rejected} row{result.rejected === 1 ? "" : "s"} set aside
                  </summary>
                  <ul className="cb:mt-2 cb:flex cb:flex-col cb:gap-1.5">
                    {result.rejectedRows.map((r) => (
                      <li key={r.line} className="cb:rounded-md cb:bg-subtle cb:px-2.5 cb:py-1.5">
                        <span className="cb:text-xs cb:text-muted">Line {r.line} · </span>
                        <span className="cb:text-ink">{r.reason}</span>
                        {r.raw ? <span className="cb:mt-0.5 cb:block cb:truncate cb:font-mono cb:text-[11.5px] cb:text-muted">{r.raw}</span> : null}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : (
                <p className="cb:text-xs cb:text-muted">Every row was read.</p>
              )}
              {result.delivery.posted ? <p className="cb:text-xs cb:text-muted">The summary and its questions are in the family chat.</p> : null}
            </div>
          ) : result && !result.ok && !result.needsDateOrder ? (
            <p className="cb:rounded-ctl cb:bg-danger-subtle cb:p-3 cb:text-[13px] cb:text-danger">{result.error ?? result.note}</p>
          ) : null}
        </div>

        <footer className="cb:flex cb:justify-end cb:gap-2 cb:border-t cb:border-line cb:p-4">
          <DialogClose className="cb:btn cb:btn-quiet cb:focus-ring">{result?.ok ? "Done" : "Cancel"}</DialogClose>
          {!result?.ok ? (
            <button type="button" className="cb:btn cb:btn-primary cb:focus-ring" disabled={!ready || busy} onClick={() => void submit()}>
              {busy ? "Reading…" : "Import"}
            </button>
          ) : null}
        </footer>
      </DialogContent>
    </Dialog>
  );
}
