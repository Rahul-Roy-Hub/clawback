import type { NextConfig } from "next";

// The standalone ClawBack demo: a static export that runs ClawBack's engine in
// the browser on fictional sample data.
//
// The engine and UI are shared with the OpenClaw plugin, which runs on Node
// and so imports its TypeScript files with `.js` specifiers (NodeNext).
// Turbopack can't map those onto `.ts`/`.tsx`, so the web app builds with
// Next's bundled webpack and `extensionAlias`.
const nextConfig: NextConfig = {
  output: "export",
  reactStrictMode: true,
  typescript: { tsconfigPath: "tsconfig.web.json" },
  experimental: {
    extensionAlias: { ".js": [".ts", ".tsx", ".js"] },
  },
};

export default nextConfig;
