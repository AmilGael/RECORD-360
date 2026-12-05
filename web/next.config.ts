import path from "node:path";
import type { NextConfig } from "next";
import { patchesFingerprint } from "./src/lib/build/patches-fingerprint";
import { SECURITY_HEADERS } from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  // patch-package edits node_modules (see patches/) without changing package
  // versions, and Next's build cache tells node_modules apart by version only.
  // Without the patches in the cache key, a build that restores .next/cache
  // silently ships the unpatched code.
  webpack(config) {
    if (config.cache && typeof config.cache === "object") {
      config.cache.version = `${config.cache.version}|patches:${patchesFingerprint(path.join(__dirname, "patches"))}`;
    }
    return config;
  },
  // Security headers live here (not netlify.toml [[headers]]): the Netlify Next.js
  // runtime serves responses through Next and ignores netlify.toml headers, so
  // next.config's headers() is the only place that reliably reaches every route.
  async headers() {
    // /api/media is excluded: config-level headers OVERRIDE headers a route
    // handler sets on its response (verified against the running server), and
    // the media route needs per-content-type CSPs — a locked-down sandbox for
    // images/video, a viewer-compatible CSP for PDFs (Chrome's PDF viewer
    // cannot render under `sandbox`, crbug 413851). With the blanket rule in
    // place, the global CSP silently replaced the media route's hardened one.
    // The route re-sends the transport headers (nosniff, HSTS) itself.
    return [{ source: "/((?!api/media/).*)", headers: SECURITY_HEADERS }];
  },
  // Dev-only opt-in: let the Next dev server accept requests proxied through a
  // Cloudflare quick tunnel during external testing. Off by default (production
  // is unaffected — allowedDevOrigins only applies to `next dev`). Enable with
  // DEV_TUNNEL=1 when running the dev server behind a tunnel.
  ...(process.env.DEV_TUNNEL ? { allowedDevOrigins: ["*.trycloudflare.com"] } : {}),
  // The title and install tags are read per request (they follow the language).
  // Next would stream them into <body> for ordinary browsers, where Chrome does
  // not see the manifest link, so every user agent gets them in <head>.
  htmlLimitedBots: /.*/,
  // Keep pdfkit out of the webpack bundle so its built-in AFM fonts load at
  // runtime from the node_modules filesystem (not inlined into the bundle).
  serverExternalPackages: ["pdfkit"],
  experimental: {
    // Next turns its separate build worker off when a webpack hook exists; keep it.
    webpackBuildWorker: true,
    // Phone photos / PDFs exceed the 1 MB server-action default and were failing.
    // Kept above the largest per-type upload cap (50mb, see lib/registro/upload.ts)
    // so oversize files get a graceful message instead of an opaque framework error.
    serverActions: { bodySizeLimit: "60mb" },
  },
};

export default nextConfig;
