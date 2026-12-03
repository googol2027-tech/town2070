
/* TOWN 2070 — Rapfi Renju Worker
 * Creates a fresh WASM engine instance for every move.
 */
"use strict";

const ENGINE_BASE =
  "https://quhppvskgbnvngqmlijj.supabase.co/storage/v1/object/public/gomoku-engine/";

let loaderReady = false;
let loaderError = "";
let busy = false;

function parseMove(line) {
  const match = String(line || "").trim().match(/^(\d+)\s*,\s*(\d+)$/);
  if (!match) return null;

  const x = Number(match[1]);
  const y = Number(match[2]);

  if (x < 0 || x >= 15 || y < 0 || y >= 15) return null;

  return { x, y };
}

function isNormalExit(error) {
  return !!error && (
    error.status === 0 ||
    /Program terminated with exit\(0\)/i.test(
      String(error.message || error)
    )
  );
}

function loadEngineScript() {
  if (loaderError) throw new Error(loaderError);
  if (loaderReady) return;

  try {
    importScripts(ENGINE_BASE + "rapfi-single-simd128.js");

    if (typeof self.Rapfi !== "function") {
      throw new Error("Rapfi JS 로더를 찾을 수 없습니다.");
    }

    loaderReady = true;
  } catch (error) {
    loaderError = error.message || String(error);
    throw error;
  }
}

async function calculateMove(data) {
  loadEngineScript();

  let latestMove = null;

  const ai = await self.Rapfi({
    noExitRuntime: true,

    locateFile: file => ENGINE_BASE + file,

    onReceiveStdout: line => {
      const move = parseMove(line);
      if (move) latestMove = move;
    },

    printErr: line => {
      self.postMessage({
        type: "log",
        message: String(line)
      });
    }
  });

  const timeout = Math.max(
    500,
    Math.min(30000, Number(data.timeout) || 4200)
  );

  const moves = Array.isArray(data.moves) ? data.moves : [];

  ai.sendCommand("START 15");
  ai.sendCommand("INFO rule 4");
  ai.sendCommand("INFO timeout_turn " + timeout);
  ai.sendCommand("BOARD");

  for (const move of moves) {
    const x = Number(move.x);
    const y = Number(move.y);
    const player = Number(move.player);

    if (
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      x < 0 || x >= 15 ||
      y < 0 || y >= 15 ||
      (player !== 1 && player !== 2)
    ) {
      throw new Error("대국 기록에 잘못된 좌표가 있습니다.");
    }

    ai.sendCommand(x + "," + y + "," + player);
  }

  try {
    ai.sendCommand("DONE");
  } catch (error) {
    if (!(isNormalExit(error) && latestMove)) {
      throw error;
    }
  }

  if (!latestMove) {
    throw new Error("엔진이 착수 좌표를 반환하지 않았습니다.");
  }

  return latestMove;
}

self.onmessage = async event => {
  const data = event.data || {};

  if (data.type === "init") {
    try {
      loadEngineScript();
      self.postMessage({ type: "ready" });
    } catch (error) {
      self.postMessage({
        type: "error",
        requestId: 0,
        message: error.message || String(error)
      });
    }
    return;
  }

  if (data.type !== "move") return;

  if (busy) {
    self.postMessage({
      type: "error",
      requestId: data.requestId,
      message: "엔진이 이전 수를 계산 중입니다."
    });
    return;
  }

  busy = true;

  try {
    const move = await calculateMove(data);

    self.postMessage({
      type: "move",
      requestId: data.requestId,
      x: move.x,
      y: move.y
    });
  } catch (error) {
    self.postMessage({
      type: "error",
      requestId: data.requestId,
      message: error.message || String(error)
    });
  } finally {
    busy = false;
  }
};
