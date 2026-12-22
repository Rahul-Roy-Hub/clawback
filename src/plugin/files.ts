import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ClawbackError } from "../engine/ledger.js";
import type { StatementFile } from "./service.js";

// Statements are read by reference: an attachment the family sent, or a file
// path inside the folders ClawBack may read. The model never types the rows.

export const STATEMENT_EXTENSIONS = new Set([".csv", ".tsv", ".txt"]);
export const MAX_STATEMENT_BYTES = 2 * 1024 * 1024;

export interface StatementRoots {
  /** Folders a plain path may point into (the agent workspace, OpenClaw's state folder). */
  roots: string[];
  /** Folders where channel attachments land, searched for `media://` references. */
  mediaDirs: string[];
  /** The bundled sample household, for `demo:` references in demo mode. */
  demoDir?: string;
}

function inside(child: string, parent: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

async function real(p: string): Promise<string | null> {
  try {
    return await fs.realpath(p);
  } catch {
    return null;
  }
}

async function findMedia(id: string, dirs: string[]): Promise<string | null> {
  const safe = path.basename(id);
  if (!safe || safe !== id.split(/[\\/]/u).pop()) return null;
  for (const dir of dirs) {
    const direct = await real(path.join(dir, safe));
    if (direct && inside(direct, dir)) return direct;
    let entries: string[] = [];
    try {
      entries = await fs.readdir(dir);
    } catch {
      continue;
    }
    const hit = entries.find((e) => e === safe || e.startsWith(`${safe}.`) || e.startsWith(`${safe}-`) || e.startsWith(`${safe}_`));
    if (hit) return path.join(dir, hit);
  }
  return null;
}

export async function resolveStatementPath(ref: string, opts: StatementRoots): Promise<string> {
  const raw = ref.trim().replace(/^["'`]|["'`]$/gu, "");
  if (raw.startsWith("demo:")) {
    if (!opts.demoDir) throw new ClawbackError("Sample statements are only available in demo mode.", "no_demo");
    const p = await real(path.resolve(opts.demoDir, raw.slice(5)));
    const dir = await real(opts.demoDir);
    if (!p || !dir || !inside(p, dir)) throw new ClawbackError(`There's no sample file called ${raw.slice(5)}.`, "no_file");
    return p;
  }
  if (raw.startsWith("media://")) {
    const id = raw.slice("media://".length).split("/").filter(Boolean).pop() ?? "";
    const found = await findMedia(id, opts.mediaDirs);
    if (!found) throw new ClawbackError("I couldn't open that attachment. Try sending the CSV again, or drop it on the ClawBack page.", "no_file");
    return found;
  }
  const asPath = raw.startsWith("file://") ? fileURLToPath(raw) : raw;
  const candidates = path.isAbsolute(asPath) ? [asPath] : opts.roots.map((r) => path.resolve(r, asPath));
  for (const c of candidates) {
    const p = await real(c);
    if (!p) continue;
    for (const root of opts.roots) {
      const r = await real(root);
      if (r && inside(p, r)) return p;
    }
    throw new ClawbackError("ClawBack only reads statements from the agent workspace or OpenClaw's own folders.", "outside_roots");
  }
  throw new ClawbackError(`I can't find ${path.basename(asPath)}. Send it as an attachment, or drop it on the ClawBack page.`, "no_file");
}

export async function readStatementRef(ref: string, opts: StatementRoots): Promise<StatementFile> {
  const p = await resolveStatementPath(ref, opts);
  const ext = path.extname(p).toLowerCase();
  if (ext && !STATEMENT_EXTENSIONS.has(ext)) {
    throw new ClawbackError(`ClawBack reads CSV or TSV statement exports, not ${ext} files. Most banks offer "Download as CSV".`, "bad_type");
  }
  const stat = await fs.stat(p);
  if (!stat.isFile()) throw new ClawbackError("That isn't a file.", "no_file");
  if (stat.size > MAX_STATEMENT_BYTES) throw new ClawbackError("That statement is over 2 MB. Export a shorter date range.", "too_big");
  const text = (await fs.readFile(p, "utf8")).replace(/^\uFEFF/u, "");
  return { text, fileName: path.basename(p) };
}
