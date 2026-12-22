import assert from "node:assert/strict";
import { easternDateKeys } from "./eastern-dates.mjs";

// At 9:27 PM ET on Dec 21, UTC is already Dec 22. ESPN still expects Dec 21.
assert.deepEqual(
  easternDateKeys(new Date("2026-12-22T02:27:00Z"), 3),
  ["20261221", "20261222", "20261223"]
);
assert.deepEqual(
  easternDateKeys(new Date("2026-03-08T05:30:00Z"), 2),
  ["20260308", "20260309"]
);
console.log("Eastern-time ESPN schedule date tests passed.");
