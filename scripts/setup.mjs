#!/usr/bin/env node
// Installs ClawBack into the OpenClaw on this machine.
//
//   node scripts/setup.mjs --group -1001234567890   allow this Telegram group, demo mode on
//   node scripts/setup.mjs --no-demo                 a real household, no sample data
//   node scripts/setup.mjs --skip-install            reuse node_modules
//   node scripts/setup.mjs --dry-run                 print every step, run nothing
//
// Each step is an ordinary OpenClaw or npm command, printed before it runs, so
// the same setup can be done by hand. Nothing here touches your API key or bot
// token: OpenClaw's own onboarding and `openclaw channels add` handle those.

import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MIN_OPENCLAW = "2026.12.15";
const isWin = process.platform === "win32";

// ------------------------------------------------------------------ options

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const option = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const known = new Set(["--group", "--no-demo", "--skip-install", "--dry-run", "--help", "-h"]);
for (const [i, a] of argv.entries()) {
  if (a.startsWith("-") && !known.has(a) && argv[i - 1] !== "--group") fail(`Unknown option ${a}. Run with --help.`);
}
if (flag("--help") || flag("-h")) {
  console.log(readUsage());
  process.exit(0);
}

const dryRun = flag("--dry-run");
const demoMode = !flag("--no-demo");
const group = option("--group");
if (flag("--group") && (!group || !/^-\d{5,}$/u.test(group))) {
  fail("--group needs the Telegram group chat ID, a negative number such as -1001234567890.");
}

// ------------------------------------------------------------------ helpers

function readUsage() {
  return [
    "Usage: node scripts/setup.mjs [--group <telegram-chat-id>] [--no-demo] [--skip-install] [--dry-run]",
    "",
    "  --group <id>     Allow this Telegram group; anyone in it can talk to the agent without @-mentioning it,",
    "                   and there the agent can use only ClawBack's tools and send messages",
    "  --no-demo        Install without the fictional household and the demo commands",
    "  --skip-install   Reuse node_modules instead of running npm ci",
    "  --dry-run        Print every step without running it",
  ].join("\n");
}

function fail(message) {
  console.error(`\n✗ ${message}`);
  process.exit(1);
}

/** In a dry run a failed check is a warning, so the remaining steps still print. */
function check(ok, message) {
  if (ok) return true;
  if (!dryRun) fail(message);
  console.log(`! ${message}\n  (dry run: carrying on)`);
  return false;
}

function step(title) {
  console.log(`\n── ${title}`);
}

/** Quotes an argument for cmd.exe, which npm and openclaw shims need on Windows. */
function quote(arg) {
  if (!isWin || !/[\s"&|<>^()%!]/u.test(arg)) return arg;
  return `"${arg.replace(/"/gu, '""')}"`;
}

function run(cmd, args, { capture = false, allowFail = false } = {}) {
  console.log(`> ${[cmd, ...args].map((a) => (/\s/u.test(a) ? `"${a}"` : a)).join(" ")}`);
  if (dryRun && !capture) return { status: 0, stdout: "" };
  const options = { cwd: root, stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit", encoding: "utf8" };
  // On Windows npm and openclaw are .cmd shims, which only run through cmd.exe,
  // so the command line is quoted here and passed as one string.
  const r = isWin ? spawnSync([cmd, ...args].map(quote).join(" "), { ...options, shell: true }) : spawnSync(cmd, args, options);
  if (r.error) {
    if (allowFail) return { status: 1, stdout: "" };
    fail(`Couldn't run ${cmd}: ${r.error.message}`);
  }
  if (r.status !== 0 && !allowFail) fail(`${cmd} ${args[0] ?? ""} failed (exit ${r.status}).`);
  return { status: r.status ?? 1, stdout: r.stdout ?? "" };
}

function nodeOk(version) {
  const [major, minor] = version.split(".").map(Number);
  return (major === 24 && minor >= 16) || (major === 26 && minor >= 1) || major > 26;
}

function versionAtLeast(found, wanted) {
  const a = found.split(".").map(Number);
  const b = wanted.split(".").map(Number);
  for (let i = 0; i < b.length; i++) {
    if ((a[i] ?? 0) !== b[i]) return (a[i] ?? 0) > b[i];
  }
  return true;
}

// ------------------------------------------------------------------ 1. checks

step("Checking Node.js and OpenClaw");
const node = process.versions.node;
if (check(nodeOk(node), `OpenClaw needs Node.js 24.16+ (24.x) or 26.1+, and this is ${node}. Install a newer Node, open a new terminal and run this again.`)) {
  console.log(`Node.js ${node} ✓`);
}

const oc = run("openclaw", ["--version"], { capture: true, allowFail: true });
const ocVersion = oc.stdout.match(/\d{4}\.\d{1,2}\.\d{1,2}/u)?.[0];
if (
  check(
    oc.status === 0 && Boolean(ocVersion),
    `OpenClaw isn't on your PATH. Install it with:\n  npm install -g openclaw@${MIN_OPENCLAW} --allow-scripts=openclaw\n  openclaw onboard --install-daemon`,
  ) &&
  check(versionAtLeast(ocVersion, MIN_OPENCLAW), `ClawBack needs OpenClaw ${MIN_OPENCLAW} or later, and this is ${ocVersion}.`)
) {
  console.log(`OpenClaw ${ocVersion} ✓`);
}

// ------------------------------------------------------------------ 2. build

if (!flag("--skip-install")) {
  step("Installing dependencies (install scripts off)");
  run("npm", ["ci", "--ignore-scripts"]);
}

step("Building the plugin and its Control UI page");
run("npm", ["run", "build"]);
run("openclaw", ["plugins", "build", "--root", root]);

// ------------------------------------------------------------------ 3. install

step("Installing ClawBack into OpenClaw");
const existing = dryRun ? { status: 1 } : run("openclaw", ["plugins", "inspect", "clawback", "--json"], { capture: true, allowFail: true });
if (existing.status === 0) {
  console.log("ClawBack is already installed; reloading it with the new build.");
  run("openclaw", ["plugins", "reload", "clawback", "--wait"]);
} else {
  console.log("OpenClaw will show ClawBack's capabilities and ask you to accept them.");
  run("openclaw", ["plugins", "install", "--link", root]);
}

// ------------------------------------------------------------------ 4. config

step("Configuring ClawBack" + (group ? " and your Telegram group" : ""));
// Anyone in the family group can talk to the agent, so there it gets ClawBack's
// tools and the message tool only: no shell, files, browser or web. ClawBack
// reads attachments and posts its button messages itself.
// "clawback" is the plugin id, which OpenClaw expands to all of ClawBack's tools.
const GROUP_TOOLS = { allow: ["clawback", "message"] };
// The agent calls tools from small scripts (Code Mode). OpenClaw's default Node
// executor is not a security boundary, so with a group of other people the
// scripts run in the isolated QuickJS executor instead. "auto" keeps
// OpenClaw's automatic activation.
const CODE_MODE = { enabled: "auto", executor: "quickjs" };
const patch = {
  plugins: { entries: { clawback: { config: { demoMode } } } },
  ...(group
    ? {
        channels: { telegram: { groups: { [group]: { groupPolicy: "open", requireMention: false, tools: GROUP_TOOLS } } } },
        tools: { codeMode: CODE_MODE },
      }
    : {}),
};
console.log(JSON.stringify(patch, null, 2));
const dir = mkdtempSync(path.join(tmpdir(), "clawback-setup-"));
const file = path.join(dir, "openclaw.patch.json5");
try {
  writeFileSync(file, `${JSON.stringify(patch, null, 2)}\n`);
  run("openclaw", ["config", "patch", "--file", file, "--dry-run"]);
  run("openclaw", ["config", "patch", "--file", file]);
} finally {
  rmSync(dir, { recursive: true, force: true });
}

// ------------------------------------------------------------------ 5. check

step("What OpenClaw loaded");
run("openclaw", ["plugins", "inspect", "clawback", "--runtime"], { allowFail: true });

console.log(`
✓ ClawBack is installed${dryRun ? " (dry run: nothing was changed)" : ""}.

Next:
  • In your family group, ${demoMode ? "send /clawback_demo to start the sample story, or say" : "say"} "Set up ClawBack for <your family's first names>."
  • Open the page with \`openclaw dashboard\` and choose ClawBack in the sidebar.${
    group ? "" : "\n  • To let the family group talk to the agent without @-mentions, run this again with --group <chat id>."
  }
  • After changing ClawBack's code: npm run build, then openclaw plugins reload clawback.
`);
