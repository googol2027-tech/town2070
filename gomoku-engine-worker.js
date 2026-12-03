/* TOWN 2070 — Rapfi Renju Web Worker
 * Loads the public Rapfi WASM assets from the project's Supabase Storage bucket.
 * Protocol: Gomocup/Piskvork. Rule 4 = Renju.
 */
"use strict";

const ENGINE_BASE = "https://quhppvskgbnvngqmlijj.supabase.co/storage/v1/object/public/gomoku-engine/";
let engine = null;
let initializing = null;
let fatalError = "";
let busy = false;
let latestMove = null;

function parseMove(line) {
  const match = String(line || "").trim().match(/^(\d+)\s*,\s*(\d+)$/);
  if (!match) return null;
  return { x: Number(match[1]), y: Number(match[2]) };
}

async function initialize() {
  if (engine) return engine;
  if (initializing) return initializing;

  initializing = (async () => {
    // This is the loader JS from the Rapfi release, hosted in Supabase Storage.
    importScripts(ENGINE_BASE + "rapfi-single-simd128.js");

    if (typeof Rapfi !== "function") {
      throw new Error("Rapfi 로더를 찾을 수 없습니다. Supabase의 JS 파일을 확인해 주세요.");
    }

    engine = await Rapfi({
      locateFile: (file) => ENGINE_BASE + file,
      onReceiveStdout: (line) => {
        const move = parseMove(line);
        if (move) latestMove = move;
      },
      onAbort: (reason) => {
        fatalError = "Rapfi WASM 실행 중단: " + String(reason || "알 수 없는 오류");
      }
    });

    // Rapfi's Gomocup protocol: 4 means Renju.
    engine.sendCommand("START 15");
    engine.sendCommand("INFO rule 4");
    return engine;
  })();

  try {
    return await initializing;
  } catch (error) {
    fatalError = error && error.message ? error.message : String(error);
    throw error;
  }
}

self.onmessage = async (event) => {
  const data = event.data || {};

  if (data.type === "init") {
    try {
      await initialize();
      self.postMessage({ type: "ready" });
    } catch (error) {
      fatalError = error && error.message ? error.message : String(error);
      self.postMessage({ type: "error", requestId: 0, message: fatalError });
    }
    return;
  }

  if (data.type !== "move") return;
  if (busy) {
    self.postMessage({ type: "error", requestId: data.requestId, message: "엔진이 이전 수를 계산 중입니다." });
    return;
  }

  busy = true;
  latestMove = null;
  try {
    if (fatalError) throw new Error(fatalError);
    await initialize();

    const timeout = Math.max(500, Math.min(30000, Number(data.timeout) || 4200));
    const moves = Array.isArray(data.moves) ? data.moves : [];

    // Rebuild the current position for every request. This avoids state drift
    // after undo/new-game actions in the UI.
    engine.sendCommand("INFO timeout_turn " + timeout);
    engine.sendCommand("BOARD");
    for (const move of moves) {
      const x = Number(move.x), y = Number(move.y), player = Number(move.player);
      if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x >= 15 || y < 0 || y >= 15 || (player !== 1 && player !== 2)) {
        throw new Error("대국 기록에 잘못된 좌표가 있습니다.");
      }
      engine.sendCommand(x + "," + y + "," + player);
    }
    engine.sendCommand("DONE");

    if (!latestMove) {
      throw new Error("Rapfi 엔진이 착수 좌표를 반환하지 않았습니다.");
    }

    self.postMessage({
      type: "move",
      requestId: data.requestId,
      x: latestMove.x,
      y: latestMove.y
    });
  } catch (error) {
    self.postMessage({
      type: "error",
      requestId: data.requestId,
      message: error && error.message ? error.message : String(error)
    });
  } finally {
    busy = false;
  }
};
