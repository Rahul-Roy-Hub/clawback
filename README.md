# 🦞 ClawBack

**The subscriptions your family forgot about, found, owned and actually cancelled.**

[![Watch the ClawBack demo video on YouTube](https://i.ytimg.com/vi/w3EHyjtnfLI/maxresdefault.jpg)](https://youtu.be/w3EHyjtnfLI)

**[Try the live demo](https://clawback-openclaw.vercel.app/)** in your browser, with nothing to install and no sign-in.

▶ Two short videos, both on sample data:

- **[Quick tour](https://youtu.be/w3EHyjtnfLI)** (74 seconds): what ClawBack does, made from the web demo's real screens and screenshots of the Telegram group.
- **[The workflow running in Telegram](https://youtu.be/Hh7RIp4a1Rk)** (51 seconds): a real recording of the OpenClaw agent importing a card export, asking about a leak and warning about a free trial. Waits are shortened.

ClawBack is an [OpenClaw](https://github.com/openclaw/openclaw) agent that lives in your family's Telegram group. Send it the CSV exports from your bank and card accounts and it:

1. **Finds what repeats**: monthly, weekly, 4-weekly and yearly charges, free trials that quietly turned paid, price rises, double charges, and two people paying for the same service.
2. **Asks whose each one is**, with buttons in the group: *"Whose is Xbox Game Pass? $19.99/mo on Maya's checking since Jul 9."* `[Maya] [Sam] [Leo]`
3. **Raises the alarm before a free trial turns paid**, and gets someone to claim the cancellation: *"I'll cancel it."*
4. **Checks the next statement.** A cancellation only counts once a later statement shows the charge stopped. If it comes back anyway, ClawBack says so.

Everything also appears on a **ClawBack page in OpenClaw's Control UI**. The page has a "Clawed back" total, a 30-day timeline of renewals and deadlines, the leaks ranked by cost, and every subscription with the statement lines behind it.

Built for the [DEV OpenClaw Challenge, Round 2](https://dev.to/challenges/openclaw-2026-12-16), track **All I Want for Clawmas**.

> **What ClawBack never does:** it never logs in to a bank, never contacts a merchant, never cancels anything itself and never moves money. A person cancels. ClawBack reminds, records and checks.

---

## Try it in two minutes (no OpenClaw needed)

The web demo runs ClawBack's real engine in your browser, on a fictional household, beside a simulated family chat.

**Online:** open **https://clawback-openclaw.vercel.app/**.

**On your own computer** (Node.js 20.9 or later), from the repository folder:

```bash
npm ci --ignore-scripts
npm run dev
```

npm may warn about the engine version below Node 24.16. That's OpenClaw's minimum, and the web demo doesn't need it.

Then open http://localhost:3000.

Either way:

- **Load the sample household** to see the dashboard filled in, or
- **Start the story from day one** and step through it in the **Family chat** panel. Maya sends the checking exports, Sam sends his card export, Sam forwards a Disney+ trial receipt, the clock moves to Christmas Eve, and the January statements arrive. Switch between Maya, Sam and Leo to tap buttons as each of them.

Nothing leaves your browser. The demo keeps its state in `localStorage`; **Reset** wipes it.

---

## Run it in OpenClaw (about 10 minutes)

### What you need

| | |
|---|---|
| **Node.js** | 24.16 or later on the 24.x line, or 26.1 or later (`node --version`) |
| **OpenClaw** | 2026.12.15 or later |
| **A model** | ClawBack was built and tested with Anthropic's **Claude Opus 5.5** (`anthropic/claude-opus-5-5`), using your own Anthropic API key |
| **Telegram** | A bot from [@BotFather](https://t.me/BotFather) and a family group |

### 1. Install OpenClaw and choose the model

```bash
npm install -g openclaw@2026.12.15 --allow-scripts=openclaw
openclaw onboard --install-daemon        # choose "Anthropic API key" and paste your key
openclaw models set anthropic/claude-opus-5-5
```

### 2. Connect Telegram

1. In @BotFather, create a bot and copy its token. Turn **group privacy off** (`/setprivacy` → Disable) so the bot sees ordinary group messages.
2. Add the token to OpenClaw:

   ```bash
   openclaw channels add --channel telegram --token <your-bot-token>
   openclaw channels status --probe
   ```

3. Create the family group and add the bot. If you added the bot before turning privacy off, remove it and add it again.
4. Find the group's chat ID. It's a negative number such as `-1001234567890`. Run `openclaw logs --follow` and send a message in the group, or see [OpenClaw's Telegram setup](https://docs.openclaw.ai/channels/telegram/setup).

OpenClaw ignores Telegram groups until you allow them. The setup script in the next step allows yours, so anyone in the group can talk to the agent without @-mentioning it. In that group the agent can use only ClawBack's tools and send messages: no shell, files, browser or web search.

### 3. Install ClawBack

From the folder that contains this README:

```bash
node scripts/setup.mjs --group -1001234567890
```

The script:

1. checks your Node and OpenClaw versions;
2. installs dependencies with `npm ci --ignore-scripts` and builds the plugin (`npm run build`, then `openclaw plugins build` for the Control UI page);
3. runs `openclaw plugins install --link .`, and OpenClaw asks you to review and accept ClawBack's capabilities. If ClawBack is already installed, it runs `openclaw plugins reload clawback` instead;
4. applies a config patch that turns on demo mode, allows your group, limits the agent there to ClawBack's tools and the message tool, and runs the agent's tool scripts in OpenClaw's isolated QuickJS executor (`openclaw config patch`, shown before it's applied);
5. prints `openclaw plugins inspect clawback --runtime` so you can see the tools, commands and services that loaded.

The inspect output includes an info notice, *Uses older OpenClaw APIs*. ClawBack adds its settings schema through `openclaw/plugin-sdk/tool-plugin`, the way OpenClaw's bundled knowledge plugin does, and OpenClaw's own guidance is to keep that path until a replacement ships.

Options: `--no-demo` installs without the sample household and demo commands, `--skip-install` reuses `node_modules`, and `--dry-run` prints every step without running it.

If you'd rather do it by hand, the script runs exactly these commands, and the patch it applies is [`scripts/openclaw.patch.example.json5`](scripts/openclaw.patch.example.json5) with your group ID filled in.

### 4. Let yourself run commands

Anyone in the group can talk to the agent and tap ClawBack's buttons, but OpenClaw only runs slash commands such as `/clawback_demo` for senders listed in `channels.telegram.allowFrom`. Otherwise the bot answers *"You are not authorized to use this command."* Add your own numeric Telegram user ID (`/whoami@<your bot>` in the group shows it):

```bash
openclaw config set channels.telegram.allowFrom '["<your Telegram user ID>"]'
```

The command replaces the list, so include any IDs already there. Listing yourself also lets you message the bot directly without pairing.

### 5. Say hello

In the family group:

- **Real household:** *"Set up ClawBack for Maya, Sam and Leo"*, with your family's first names. Then attach a statement export (CSV or TSV) from your bank's website. Install with `--no-demo` for a real household: the daily alarms and the weekly check-in only run outside demo mode.
- **Demo household:** send `/clawback_demo` to start the Rivera family's story in this group, or `/clawback_demo load` to load it with every statement already imported.

The first time someone taps a button, ClawBack asks *"Which family member are you?"* once and remembers their Telegram account.

Open the page with `openclaw dashboard` and choose **ClawBack** in the sidebar.

### Demo commands (demo mode only)

| Command | What it does |
|---|---|
| `/clawback_demo` · `load` · `reset` | Start the story in this chat, load everything at once, or erase it |
| `/as Leo` · `/as off` | Count the next taps and messages as another family member, so one phone can play the whole family |
| `/demo_day 2026-12-24` · `/demo_day next` | Move the demo clock and post whatever is due that day (trial alarms, reminders, checks) |

To bring in the January statements that prove the cancellations, use **Import January statements** on the ClawBack page.

### Settings

Under `plugins.entries.clawback.config`:

| Key | Default | Meaning |
|---|---|---|
| `demoMode` | `false` | Bundle the fictional household and the demo commands. The daily schedule is off in demo mode. |
| `dueHour` | `9` | Hour of the daily run (alarms, reminders, verification), in the household's time zone |
| `checkinWeekday` / `checkinHour` | `sun` / `18` | When the weekly round-up is posted |
| `openclawCommand` | detected | How ClawBack runs the OpenClaw CLI to post messages, for unusual installs |

---

## How it works

```mermaid
flowchart LR
  subgraph TG["Family Telegram group"]
    msg["Messages and CSV attachments"]
    btn["Button taps"]
  end

  subgraph OC["OpenClaw Gateway"]
    agent["Agent (Claude Opus 5.5)<br/>+ ClawBack skill"]
    tools["10 clawback_* tools"]
    handler["Telegram button handler"]
    sched["Daily schedule"]
    page["ClawBack page<br/>(Control UI, React + Tailwind)"]
  end

  subgraph CB["ClawBack plugin"]
    ops["Operations<br/>(one schema-checked contract)"]
    svc["ClawbackService<br/>(serialised writes)"]
    engine["Engine: CSV reader, merchant names,<br/>detection, ledger, messages"]
    store[("Household state<br/>(OpenClaw keyed store)")]
  end

  msg --> agent --> tools --> ops
  btn --> handler --> svc
  page -- "session actions" --> ops
  ops --> svc --> engine
  svc <--> store
  sched --> svc
  svc -- "openclaw message send<br/>(cards with buttons)" --> TG
  svc -- "changed event" --> page
```

- **The model talks; the code counts.** Every amount, date and total on ClawBack's cards comes from its engine, never from the model. The skill tells the agent to pass statement files **by reference**, so the model never retypes statement rows.
- **One contract, three callers.** The agent's tools, the Control UI page and the button handler all go through the same operations, validated against [TypeBox schemas](src/plugin/contract.ts). The web demo calls those same operations in the browser.
- **The engine is plain TypeScript** with no OpenClaw imports ([`src/engine/`](src/engine)):
  - the CSV reader detects the delimiter, the header row, the debit sign and the date order, and sets aside every unreadable row with a reason;
  - merchant normalisation knows 51 services. A name the model proposes is accepted only if it quotes the statement line;
  - detection rules are named constants, so each one can be tested;
  - the ledger is pure state transitions, and the message builder turns them into chat cards.
- **Verification is strict.** A cancellation is verified only by a statement that covers the expected charge date plus 3 days. "Clawed back" counts only verified cancellations and trials stopped before they turned paid.
- **Live page.** Every change raises a `changed` event, so a tap in Telegram updates the open page without a reload. A change made on the page is posted to the group, marked "from the dashboard".

### The two front ends

The dashboard is one set of React + Tailwind CSS components ([`src/ui/`](src/ui)) used in two places. Its dropdowns, menus, detail panel and dialogs are [shadcn/ui](https://ui.shadcn.com) components on Radix, adapted to ClawBack's theme in [`src/ui/shadcn/`](src/ui/shadcn):

| | Where | How it gets data |
|---|---|---|
| **OpenClaw page** | [`src/control-ui.tsx`](src/control-ui.tsx), mounted natively in the Control UI | `createFeatureClient` → the plugin's operations through the Gateway |
| **Web demo** | Next.js 16 app ([`app/`](app), [`src/web/`](src/web)), exported as static files | The same operations and engine running in the browser on the bundled sample data |

The OpenClaw build prefixes every utility class (`cb:`), marks it important and leaves out Tailwind's reset, so the page can't restyle the Control UI. Colours come from the host's theme variables, so the page follows OpenClaw's light or dark theme. shadcn's token names (`popover`, `accent`, `ring` and so on) map onto the same variables, and its menus and dialogs, which open in a portal outside the page, carry the same scoped styles.

---

## The sample household

The fictional **Rivera family** (Maya, Sam and Leo) is generated by [`demo/generate.mjs`](demo/generate.mjs):

- two overlapping checking exports, with one unreadable row planted;
- 24 months of a card export with a 3-line preamble;
- January statements;
- a forwarded Disney+ trial receipt, marked as a sample.

The expected results were written by hand in [`demo/expected.json`](demo/expected.json) and [`demo/expected-january.json`](demo/expected-january.json), and the tests check the engine against them. ClawBack finds:

- 13 subscriptions, 12 of them still charging, for $382.96 a month;
- **$3,106 a year of leaks**: trials that turned paid, a service that came back, YouTube Premium paid twice, a price rise;
- after the scripted story and the January statements, **$2,830 a year clawed back**. YouTube and HelloFresh are verified as cancelled, the Disney+ trial was stopped in time, and Hulu is caught charging after its cancellation.

The tests also include a second household ClawBack was never tuned on: semicolon-separated, day-first dates, decimal commas, tab-separated, and credits in brackets.

---

## Development

```bash
npm ci --ignore-scripts
npm test              # engine, golden household, service, plugin wrapper, dashboard and web demo
npm run typecheck     # the plugin (NodeNext) and the web app (bundler)
npm run build         # plugin into dist/, plus the Control UI stylesheet
npm run dev           # web demo at http://localhost:3000
npm run web:build     # static web demo in out/
npm run oc:build      # build, then `openclaw plugins build` (needs OpenClaw installed)
npm run oc:validate   # `openclaw plugins validate`
npm run demo:generate # rewrite the sample CSVs (deterministic)
```

After changing the plugin's code, rebuild and run `openclaw plugins reload clawback`.

`out/` works from the root of any static host. To serve it from a sub-path (for example a GitHub Pages project site), set `basePath` in [`next.config.ts`](next.config.ts).

The plugin's TypeScript imports use `.js` specifiers because OpenClaw runs it on Node. Turbopack can't map those to `.ts`/`.tsx` files, so the web app builds with Next's bundled webpack (`--webpack`) and `experimental.extensionAlias`.

### Project layout

| Path | What's there |
|---|---|
| `src/engine/` | CSV reader, merchant names, detection, ledger, chat messages. No OpenClaw imports |
| `src/plugin/` | Service, operation contract, shared operation handlers, Telegram formatting, file references |
| `src/index.ts` | The OpenClaw plugin entry: tools, page operations, button handler, demo commands, daily schedule |
| `src/control-ui.tsx` | The ClawBack page for OpenClaw's Control UI |
| `src/ui/` | Dashboard components, view logic and theme (shared) |
| `src/ui/shadcn/` | shadcn/ui components (Select, DropdownMenu, Sheet, Dialog, AlertDialog, ToggleGroup), restyled for ClawBack |
| `src/web/`, `app/` | The Next.js web demo and its simulated family chat |
| `skills/clawback/` | The skill that tells the agent which tool to use and how to reply |
| `demo/` | The fictional household and its expected results |
| `scripts/` | Setup script, config patch example, demo-data bundler |
| `tests/` | Vitest suites |

---

## Privacy and safety

- **Statements are stored on your machine**, in OpenClaw's local state. ClawBack reads CSV/TSV exports up to 2 MB. It never asks for bank logins and doesn't connect to banks.
- **Your model provider can see a statement attached in chat.** OpenClaw adds the text of attached files to the message the agent reads. To avoid that, import the file on the ClawBack page, where it goes straight to the engine. Either way, the agent sees ClawBack's summaries, and the statement lines behind one subscription when someone asks about it.
- **Amounts can be hidden in the group** (shown as •••): ask the agent to hide amounts when it sets up the household. The figures then stay on the page.
- **No action on anyone's behalf.** ClawBack never contacts a merchant, signs up, cancels or moves money. It tells people how to cancel and checks that they did.
- **The family group gets ClawBack's tools only.** OpenClaw's onboarding gives the agent every tool (`tools.profile: "full"`), including commands and files. Anyone in the group can talk to the agent, so the setup script allows only `clawback` (the plugin id, which OpenClaw expands to ClawBack's tools) and `message` there (`channels.telegram.groups.<id>.tools.allow`). Your own direct chat and the Control UI keep your normal settings. OpenClaw enforces the list itself: asked to list files in the group, the agent's call is refused with *"ls is outside the tools this run allows"*.
- **Tool scripts run in an isolated sandbox.** The agent calls tools from small JavaScript snippets (OpenClaw's Code Mode). OpenClaw's default executor for those, Node's `node:vm`, is not a security boundary, so the setup script selects OpenClaw's QuickJS executor (`tools.codeMode.executor: "quickjs"`), which runs each snippet in WebAssembly with no access to the host.
- **Keep other notes out of the agent's workspace.** If onboarding offered to import memories from another assistant, those notes go into the workspace under `memory/imports/`, and the agent can search them. For a shared family bot, decline the import, or move that folder out of `~/.openclaw/workspace`.

## Disclosures

- **Model provider:** Anthropic (Claude Opus 5.5) through the user's own API key, configured in OpenClaw. ClawBack itself makes no model calls; all of its calculations are deterministic code.
- **Sample data:** the Rivera household, its statements and the Disney+ receipt are fictional and generated for this project. They contain no real people, accounts or card numbers. The receipt is not from Disney.
- **Merchants:** ClawBack never contacts merchants or moves money.
- **Built with AI assistance:** this project was developed with the help of Claude Code.

## Credits

- [OpenClaw](https://github.com/openclaw/openclaw): its plugin SDK, documentation and bundled feature plugins were the reference for the operation contract and the native Control UI page.
- [Gift Ledger](https://dev.to/magdy_mahmoudmagdy_8a276/gift-ledger-an-openclaw-plugin-that-noticed-dads-present-arrives-3-days-after-christmas-11gd) (MIT), another Clawmas entry. It was studied for its plugin structure and its queue for serialised writes.
- Built with [Next.js](https://nextjs.org), [React](https://react.dev), [Tailwind CSS](https://tailwindcss.com), [shadcn/ui](https://ui.shadcn.com) and [Radix](https://www.radix-ui.com) (MIT), [tw-animate-css](https://github.com/Wombosvideo/tw-animate-css), [TypeBox](https://github.com/sinclairzx81/typebox) and [Vitest](https://vitest.dev).

## Licence

[MIT](LICENSE)
