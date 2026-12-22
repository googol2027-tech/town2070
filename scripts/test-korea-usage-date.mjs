import assert from "node:assert/strict";
import { koreaUsageDate } from "../lib/gemini-usage.js";

const samples = [
  ["2026-12-21T14:59:59.999Z", "2026-12-21"], // 23:59:59.999 KST
  ["2026-12-21T15:00:00.000Z", "2026-12-22"], // 00:00 KST, next day
  ["2026-12-31T14:59:59.999Z", "2026-12-31"], // year boundary, before midnight KST
  ["2026-12-31T15:00:00.000Z", "2027-01-01"], // year boundary, after midnight KST
  ["2026-06-01T00:00:00.000Z", "2026-06-01"]  // ordinary daytime
];

for (const [iso, expected] of samples) {
  assert.equal(koreaUsageDate(new Date(iso)), expected, `KST usage date mismatch at ${iso}`);
}

process.stdout.write("KST Gemini usage date boundaries: PASS\\n");
