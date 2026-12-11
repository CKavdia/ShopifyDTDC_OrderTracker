import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep Puppeteer (and its Chromium) out of the server bundle so it loads from
  // node_modules at runtime instead of being traced/bundled by the compiler.
  serverExternalPackages: ["puppeteer"],
  // Pin the Turbopack workspace root so a stray lockfile in a parent folder
  // (e.g. a user home directory) can't hijack module resolution.
  turbopack: {
    root: __dirname,
  },
};

export default nextConfig;
