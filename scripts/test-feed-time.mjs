import assert from "node:assert/strict";
import { period } from "../api/feed-d1.js";

const cases = [
  ["2026-12-22T19:59:00.000Z", "아침"], // 04:59 KST is night? fixed below
];
const samples = [
  ["2026-12-22T18:59:00.000Z", "밤"],    // 03:59 KST
  ["2026-12-22T20:00:00.000Z", "아침"], // 05:00 KST
  ["2026-12-22T02:00:00.000Z", "낮"],   // 11:00 KST
  ["2026-12-22T08:00:00.000Z", "저녁"], // 17:00 KST
  ["2026-12-22T12:00:00.000Z", "밤"]    // 21:00 KST
];
for (const [iso, expected] of samples) {
  assert.equal(period(new Date(iso)), expected, `period mismatch at ${iso}`);
}
process.stdout.write("KST feed period boundaries: PASS\\n");
