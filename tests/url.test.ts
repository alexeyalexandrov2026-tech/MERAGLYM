import { test } from "node:test";
import assert from "node:assert/strict";
import { isWebUrl } from "../src/lib/url";

test("http and https URLs are web links", () => {
  assert.equal(isWebUrl("https://example.com/path?q=1"), true);
  assert.equal(isWebUrl("http://example.com"), true);
  assert.equal(isWebUrl("HTTPS://EXAMPLE.COM"), true);
});

test("other schemes, relative and empty values are not web links", () => {
  assert.equal(isWebUrl("javascript:alert(1)"), false);
  assert.equal(isWebUrl(" javascript:alert(1)"), false);
  assert.equal(isWebUrl("file:///C:/Windows/System32/calc.exe"), false);
  assert.equal(isWebUrl("ms-msdt:/id PCWDiagnostic"), false);
  assert.equal(isWebUrl("data:text/html,<script>alert(1)</script>"), false);
  assert.equal(isWebUrl("/relative/path"), false);
  assert.equal(isWebUrl(""), false);
  assert.equal(isWebUrl(null), false);
  assert.equal(isWebUrl(undefined), false);
});
