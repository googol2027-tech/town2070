/* TOWN 2070 — Rapfi Renju Web Worker
 * Loads Rapfi's public WASM assets from this project's Supabase Storage bucket.
 * Protocol: Gomocup/Piskvork. Rule 4 = Renju.
 */
"use strict";

const ENGINE_BASE = "https://quhppvskgbnvngqmlijj.supabase.co/storage/v1/object/public/gomoku-engine/";
let engine = null;
let initializing = null;
let fatalError = "";
let busy = false;
let activeRequestId = null;
let waitingForMove = false;
let latestMove = null;

function postError(message, requestId) {
  self.postMessage({ type: "error", requestId, message: String(message || "Rapfi 엔진 오류") });
}

function parseMove(line) {
  const match = String(line || "").trim().match(/^(\d+)\s*,\s*(\d+)$/);
  if (!match) return null;
  return { x: Number(match[1]), y: Number(match[2]) };
}

async function initialize() {
  if (engine) return engine;
  if (initializing) return initializing;

  initializing = (async () => {
    importScripts(ENGINE_BASE + "rapfi-single-simd128.js");

    if (typeof self.Rapfi !== "function") {
      throw new Error("Rapfi JS 파일을 불러오지 못했습니다. Supabase Storage의 파일 경로를 확인해 주세요.");
    }

    const instance = await self.Rapfi({
      noExitRuntime: true,
      locateFile: file => ENGINE_BASE + file,
      onReceiveStdout: line => {
        if (!waitingForMove) return;
        const move = parseMove(line);
        if (!move) return;
        latestMove = move;
        self.postMessage({
          type: "move",
          requestId: activeRequestId,
          x: move.x,
          y: move.y
        });
      },
      printErr: line => self.postMessage({ type: "log", message: String(line) }),
      onAbort: reason => {
        fatalError = "Rapfi WASM 실행 중단: " + String(reason || "알 수 없는 오류");
      }
    });

    instance.sendCommand("START 15");
    instance.sendCommand("INFO rule 4");
    instance.sendCommand("INFO timeout_turn 1000");
    engine = instance;
    return engine;
  })();

  try {
    return await initializing;
  } catch (error) {
    fatalError = error && error.message ? error.message : String(error);
    initializing = null;
    engine = null;
    throw error;
  }
}

self.onmessage = async event => {
  const data = event.data || {};

  if (data.type === "init") {
    try {
      await initialize();
      self.postMessage({ type: "ready" });
    } catch (error) {
      postError(fatalError || (error && error.message) || error, 0);
    }
    return;
  }

  if (data.type !== "move") return;
  if (busy) {
    postError("엔진이 이전 수를 계산 중입니다.", data.requestId);
    return;
  }

  busy = true;
  activeRequestId = data.requestId;
  latestMove = null;
  waitingForMove = false;

  try {
    if (fatalError) throw new Error(fatalError);
    const ai = await initialize();
    const timeout = Math.max(500, Math.min(30000, Number(data.timeout) || 4200));
    const moves = Array.isArray(data.moves) ? data.moves : [];

    ai.sendCommand("INFO timeout_turn " + timeout);
    ai.sendCommand("BOARD");
    for (const move of moves) {
      const x = Number(move.x);
      const y = Number(move.y);
      const player = Number(move.player);
      if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x >= 15 || y < 0 || y >= 15 || (player !== 1 && player !== 2)) {
        throw new Error("대국 기록에 잘못된 좌표가 있습니다.");
      }
      ai.sendCommand(x + "," + y + "," + player);
    }

    waitingForMove = true;
    ai.sendCommand("DONE");
    waitingForMove = false;

    if (!latestMove) throw new Error("Rapfi 엔진이 착수 좌표를 반환하지 않았습니다.");
    // The onReceiveStdout callback has already sent the move to gomoku.js.
  } catch (error) {
    waitingForMove = false;
    postError(error && error.message ? error.message : error, data.requestId);
  } finally {
    busy = false;
    activeRequestId = null;
  }
};
