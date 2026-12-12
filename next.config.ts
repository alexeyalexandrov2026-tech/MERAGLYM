import type { NextConfig } from "next";

// The desktop (Electron) build sets MERAGLYM_TARGET=desktop at build time. Every
// other build — the Cloudflare/OpenNext web deploy, Docker, CI — is a "web"
// build and stays exactly as before: PostgreSQL only, with no SQLite code or
// native modules in the bundle.
const isDesktop = process.env.MERAGLYM_TARGET === "desktop";

// Files the embedded-SQLite path needs at runtime. They are loaded via dynamic
// import (see src/lib/prisma.ts), so Next's tracer does not pick them up
// automatically; force them into the standalone bundle for the desktop build.
const sqliteRuntimeFiles = [
  "./node_modules/better-sqlite3/**",
  "./node_modules/node-addon-api/**",
  "./node_modules/@prisma/adapter-better-sqlite3/**",
  "./src/generated/prisma-sqlite/**",
];

// Baseline security headers for every response (web, Docker and desktop).
// Every resource comes from the app itself (next/font self-hosts the fonts), so
// the CSP allows only 'self'. Scripts and styles keep 'unsafe-inline' because
// Next.js inlines its bootstrap scripts; a stricter policy would need
// per-request nonces, which would make every page dynamic.
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  // HTTPS only for a year, web builds only: the desktop app is served over
  // plain http://127.0.0.1, where browsers ignore the header anyway. No
  // includeSubDomains, so other sites under the same domain are not affected.
  ...(isDesktop ? [] : [{ key: "Strict-Transport-Security", value: "max-age=31536000" }]),
];

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // The service worker must be re-checked on every visit so updates reach
      // installed apps quickly.
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] },
    ];
  },
  // Inlined at build time, so `process.env.MERAGLYM_TARGET === "desktop"` is a
  // constant and the SQLite branch is removed from web builds entirely.
  env: {
    MERAGLYM_TARGET: isDesktop ? "desktop" : "web",
  },
  ...(isDesktop
    ? {
        outputFileTracingIncludes: {
          "/": sqliteRuntimeFiles,
          "/api/**": sqliteRuntimeFiles,
        },
        // Keep the native driver external so it is required at runtime rather
        // than bundled by the server compiler.
        serverExternalPackages: ["better-sqlite3", "@prisma/adapter-better-sqlite3"],
        // Turbopack's build cache (.next/cache, on by default since 16.3) does
        // not key on MERAGLYM_TARGET: a desktop build after a web build in the
        // same checkout reused the web compilation and shipped without the
        // SQLite path. Desktop builds neither read nor write that cache, so
        // it only ever holds web builds.
        experimental: {
          turbopackFileSystemCacheForBuild: false,
        },
      }
    : {
        // pg loads `pg-cloudflare` only on Cloudflare Workers, through its
        // "workerd" export, which Next's tracer never follows (it copies just
        // the Node fallback). Include the whole package so the OpenNext
        // Workers bundle can resolve it.
        outputFileTracingIncludes: {
          "/": ["./node_modules/pg-cloudflare/**"],
          "/api/**": ["./node_modules/pg-cloudflare/**"],
        },
        // Leave Prisma unbundled so the OpenNext Workers bundler resolves its
        // "workerd" build, which loads the query compiler as a Wasm module.
        // Bundled by Next, the Node build compiles Wasm at runtime, which
        // Cloudflare Workers forbid. Node servers (Docker) are unaffected.
        serverExternalPackages: ["@prisma/client", ".prisma/client"],
      }),
};

export default nextConfig;
