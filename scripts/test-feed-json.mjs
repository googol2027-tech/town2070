import assert from "node:assert/strict";
import { parseJson } from "../api/feed-d1.js";

const expected = {
  feed: [{ name: "가람", text: "문자열 안의 } 와 { 는 그대로 유지", tag: "일상" }],
  event: null
};

assert.deepEqual(parseJson(JSON.stringify(expected)), expected);
assert.deepEqual(parseJson("```json\n" + JSON.stringify(expected) + "\n```"), expected);
assert.deepEqual(parseJson("응답입니다.\n" + JSON.stringify({ ...expected, feed: [{ ...expected.feed[0], text: "쉼표, 포함" }] }) + "\n완료"), {
  ...expected,
  feed: [{ ...expected.feed[0], text: "쉼표, 포함" }]
});
assert.deepEqual(parseJson('{"feed":[{"name":"가람","text":"완료","tag":"일상",}],"event":null,}'), {
  feed: [{ name: "가람", text: "완료", tag: "일상" }],
  event: null
});
assert.throws(() => parseJson('{"feed":['), /Gemini JSON/);

process.stdout.write("Gemini feed JSON parsing and recovery: PASS\n");
