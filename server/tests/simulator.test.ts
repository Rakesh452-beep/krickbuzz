import { test } from "node:test";
import assert from "node:assert/strict";
import { isInningsComplete } from "../src/utils.js";

const chasingMatch = {
  currentInnings: 2,
  target: 214,
  runs: 213,
  wickets: 4,
  ballsLegal: 80,
  oversLimit: 20,
};

test("a chase ends as soon as the target is reached", () => {
  assert.equal(isInningsComplete(chasingMatch), false);
  assert.equal(isInningsComplete({ ...chasingMatch, runs: 214 }), true);
});

test("innings also end at the over limit or when the side is all out", () => {
  assert.equal(isInningsComplete({ ...chasingMatch, ballsLegal: 120 }), true);
  assert.equal(isInningsComplete({ ...chasingMatch, wickets: 10 }), true);
  assert.equal(isInningsComplete({ ...chasingMatch, currentInnings: 1, target: null, runs: 300 }), false);
});
