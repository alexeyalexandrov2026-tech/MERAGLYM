import { test } from "node:test";
import assert from "node:assert/strict";
import { contentSecurityPolicy } from "../src/lib/csp";

function connectSrc(policy: string): string[] {
  const directive = policy.split("; ").find((d) => d.startsWith("connect-src "));
  assert.ok(directive, "connect-src is present");
  return directive.split(" ").slice(1);
}

test("web builds let the page reach hosted Supabase projects", () => {
  assert.deepEqual(connectSrc(contentSecurityPolicy({ desktop: false })), ["'self'", "https://*.supabase.co"]);
  // A hosted project URL is already covered by the wildcard.
  const hosted = contentSecurityPolicy({ desktop: false, supabaseUrl: "https://abcdefgh.supabase.co" });
  assert.deepEqual(connectSrc(hosted), ["'self'", "https://*.supabase.co"]);
});

test("a custom-domain Supabase URL is added by its origin, only over https", () => {
  const custom = contentSecurityPolicy({ desktop: false, supabaseUrl: "https://auth.example.org/some/path" });
  assert.deepEqual(connectSrc(custom), ["'self'", "https://*.supabase.co", "https://auth.example.org"]);
  for (const bad of ["http://auth.example.org", "not a url", "javascript:alert(1)"]) {
    assert.deepEqual(connectSrc(contentSecurityPolicy({ desktop: false, supabaseUrl: bad })), [
      "'self'",
      "https://*.supabase.co",
    ]);
  }
});

test("the desktop build allows only its own origin", () => {
  assert.deepEqual(connectSrc(contentSecurityPolicy({ desktop: true, supabaseUrl: "https://x.supabase.co" })), ["'self'"]);
});

test("the rest of the policy stays strict", () => {
  const policy = contentSecurityPolicy({ desktop: false });
  for (const directive of ["default-src 'self'", "frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'"]) {
    assert.ok(policy.includes(directive), directive);
  }
});
