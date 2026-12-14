import { test } from "node:test";
import assert from "node:assert/strict";
import { isStale } from "../src/lib/stale";

const now = new Date("2026-12-13T00:00:00Z");

test("archived projects are stale whatever their last activity", () => {
  assert.equal(isStale({ archived: true, lastActivity: "2026-12-01" }, now), true);
});

test("a project untouched for three years is stale, a recent one is not", () => {
  assert.equal(isStale({ archived: false, lastActivity: "2023-12-12" }, now), true);
  assert.equal(isStale({ archived: false, lastActivity: "2024-06-01" }, now), false);
});

test("a tool with no rating data (a website) is never hidden", () => {
  assert.equal(isStale({ archived: null, lastActivity: null }, now), false);
});

test("tools the source marks deprecated, down or defunct are hidden", () => {
  assert.equal(isStale({ archived: null, lastActivity: null, deprecated: true }, now), true);
  assert.equal(isStale({ archived: null, lastActivity: null, status: "down" }, now), true);
  assert.equal(isStale({ archived: null, lastActivity: null, status: "defunct" }, now), true);
  assert.equal(isStale({ archived: null, lastActivity: null, status: "degraded" }, now), false);
  assert.equal(isStale({ archived: null, lastActivity: null, status: "live", deprecated: false }, now), false);
});
