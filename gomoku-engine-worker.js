
/* TOWN 2070 — Rapfi Renju Diagnostic Worker
 * Fresh WASM instance per move.
 * Captures all engine output for diagnosis.
 */
"use strict";

const ENGINE_BASE =
  "https://quhppvskgbnvngqmlijj.supabase.co/storage/v1/object/public/gomoku-engine/";

let loaderReady = false;
let loaderError = "";
let busy = false;

function parseMove(line) {
  const match = String(line || "")
    .trim()
    .match(/^(\d+)\s*,\s*(\d+)$/);

  if (!match) return null;

  const x = Number(match[1]);
  const y = Number(match[2]);

  if (
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    x < 0 || x >= 15 ||
    y < 0 || y >= 15
  ) return null;

  return { x, y };
}

function isNormalExit(error) {
  const message = String(
    error && error.message ? error.message : error
  );

  return (
    !!error &&
    (
      error.status === 0 ||
      /Program terminated with exit\(0\)/i.test(message)
    )
  );
}

function loadEngineScript() {
  if (loaderError) throw new Error(loaderError);
  if (loaderReady) return;

  try {
    importScripts(
      ENGINE_BASE + "rapfi-single-simd128.js"
    );

    if (typeof self.Rapfi !== "function") {
      throw new Error(
        "Rapfi JS 로더를 찾을 수 없습니다."
      );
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
  const stdoutLines = [];
  const stderrLines = [];

  const ai = await self.Rapfi({
    noExitRuntime: true,

    locateFile: file =>
      ENGINE_BASE + file,

    onReceiveStdout: line => {
      const raw = String(line || "").trim();

      stdoutLines.push(raw);

      const move = parseMove(raw);

      if (move) {
        latestMove = move;
      }
    },

    printErr: line => {
      const raw = String(line || "").trim();

      stderrLines.push(raw);

      self.postMessage({
        type: "log",
        message: raw
      });
    },

    onAbort: reason => {
      stderrLines.push(
        "WASM ABORT: " + String(reason || "unknown")
      );
    }
  });

  const timeout = Math.max(
    500,
    Math.min(
      30000,
      Number(data.timeout) || 4200
    )
  );

  const moves = Array.isArray(data.moves)
    ? data.moves
    : [];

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
      throw new Error(
        "대국 기록에 잘못된 좌표가 있습니다."
      );
    }

    ai.sendCommand(
      x + "," + y + "," + player
    );
  }

  try {
    ai.sendCommand("DONE");

  } catch (error) {
    if (!isNormalExit(error)) {
      throw error;
    }

    if (!latestMove) {
      throw new Error(
        "엔진이 정상 종료했지만 착수를 반환하지 않았습니다.\n" +
        "출력 내용: " +
        (
          stdoutLines.slice(-15).join(" | ") ||
          "출력 없음"
        ) +
        "\n오류 출력: " +
        (
          stderrLines.slice(-10).join(" | ") ||
          "없음"
        )
      );
    }
  }

  if (!latestMove) {
    throw new Error(
      "착수 좌표를 받지 못했습니다.\n" +
      "엔진 출력: " +
      (
        stdoutLines.slice(-15).join(" | ") ||
        "출력 없음"
      ) +
      "\n오류 출력: " +
      (
        stderrLines.slice(-10).join(" | ") ||
        "없음"
      )
    );
  }

  return latestMove;
}

self.onmessage = async event => {
  const data = event.data || {};

  if (data.type === "init") {
    try {
      loadEngineScript();

      self.postMessage({
        type: "ready"
      });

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
      message:
        error && error.message
          ? error.message
          : String(error)
    });

  } finally {
    busy = false;
  }
};
