import assert from "node:assert/strict";
import { koreaTime, period } from "../api/feed-d1.js";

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
const timeSamples = [
  ["2026-12-22T18:59:00.000Z", "2026년 12월 23일 수요일 03:59"],
  ["2026-12-22T02:00:00.000Z", "2026년 12월 22일 화요일 11:00"],
  ["2026-12-31T15:00:00.000Z", "2027년 1월 1일 금요일 00:00"]
];
for (const [iso, expected] of timeSamples) {
  assert.equal(koreaTime(new Date(iso)), expected, `KST date formatting mismatch at ${iso}`);
}
process.stdout.write("KST feed period and date formatting boundaries: PASS\\n");
