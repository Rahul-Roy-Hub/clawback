// ClawBack's page inside OpenClaw's Control UI. The same React + Tailwind
// dashboard as the standalone Next.js demo, mounted natively in the host:
// it calls ClawBack's operations through the gateway and refreshes on the
// plugin's `changed` event, so taps in the family chat show up here live.
//
// `openclaw plugins build` bundles this file (named in package.json
// openclaw.controlUi). Styles come from `npm run css:build`, prefixed `cb:`
// with no preflight, so nothing here restyles the host.

import { createRoot } from "react-dom/client";
import { defineControlUiPlugin, type ControlUiHost, type ControlUiNavigationItem, type ControlUiView } from "openclaw/plugin-sdk/control-ui";
import { createFeatureClient, type FeatureClientContract } from "openclaw/plugin-sdk/feature-contract";
import type { ClawbackContract } from "./plugin/contract.js";
import type { ClawbackApi, OperationName, OpInput, OpOutput } from "./ui/api.js";
import { Dashboard } from "./ui/Dashboard.js";
import "./ui/generated/clawback.css";

// Only each operation's kind travels to the browser; the schemas stay on the gateway.
const browserContract = {
  pluginId: "clawback",
  operations: {
    setup: { kind: "action" },
    import_statement: { kind: "action" },
    upload_statement: { kind: "action" },
    log_trial: { kind: "action" },
    name_merchant: { kind: "action" },
    overview: { kind: "query" },
    details: { kind: "query" },
    decide: { kind: "action" },
    set_owner: { kind: "action" },
    checkin: { kind: "action" },
    due: { kind: "action" },
    status: { kind: "query" },
    demo: { kind: "action" },
  },
} satisfies FeatureClientContract<ClawbackContract>;

function apiFor(host: ControlUiHost): ClawbackApi {
  const feature = createFeatureClient<ClawbackContract>(browserContract, host);
  return {
    surface: "openclaw",
    invoke: <K extends OperationName>(op: K, input: OpInput<K>) => feature.invoke(op, input) as Promise<OpOutput<K>>,
    onChanged: (listener) => feature.on("changed", () => listener()),
    notify: (message, severity) => {
      if (message.trim()) host.ui.showToast({ message, severity, placement: "action" });
    },
  };
}

const mountDashboard: ControlUiView = (container, context) => {
  const root = createRoot(container);
  root.render(<Dashboard api={apiFor(context.host)} />);
  return { dispose: () => root.unmount() };
};

// The published type lists `placement` on navigation items; OpenClaw's own
// plugins register `order` instead, so this matches them.
type NavigationEntry = Omit<ControlUiNavigationItem, "placement"> & { order?: number };

export default defineControlUiPlugin({
  id: "clawback",
  activate(host) {
    const page = host.ui.registerPage({ id: "overview", label: "ClawBack", mount: mountDashboard });
    const entry: NavigationEntry = { id: "clawback", label: "ClawBack", page: { id: "overview" }, icon: "🦞", order: 60 };
    const nav = host.ui.registerNavigation(entry as ControlUiNavigationItem);
    return () => {
      nav();
      page();
    };
  },
});
