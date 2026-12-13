import { test } from "node:test";
import assert from "node:assert/strict";
import { errorSummary } from "../src/lib/jobErrors";

test("only the message line of a job error is kept", () => {
  const error = 'REQUIRES_EXTERNAL_SERVICE: tool timed out\nTraceback (most recent call last):\n  File "/app/x.py", line 1';
  assert.equal(errorSummary(error), "REQUIRES_EXTERNAL_SERVICE: tool timed out");
  assert.equal(errorSummary("INVALID_INPUT: bad"), "INVALID_INPUT: bad");
  assert.equal(errorSummary(null), null);
  assert.equal(errorSummary(""), "");
  assert.equal(errorSummary("x".repeat(600))?.length, 501);
});
