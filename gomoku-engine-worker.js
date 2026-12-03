
/* TOWN 2070 — Rapfi Renju Diagnostic Worker
 * Reports the exact command where the WASM engine exits.
 * Fresh WASM instance per move.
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

function errorText(error) {
  if (!error) return "알 수 없는 오류";

  const parts = [];

  if (error.message) parts.push(error.message);
  else parts.push(String(error));

  if (error.stack) parts.push(error.stack);

  return parts.join("\n");
}

function isNormalExit(error) {
  const message = errorText(error);

  return !!error && (
    error.status === 0 ||
    /Program terminated with exit\(0\)/i.test(message)
  );
}

function loadEngineScript() {
  if (loaderError) {
    throw new Error(loaderError);
  }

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
    loaderError = errorText(error);
    throw error;
  }
}

function sendDiagnostic(stage, error, stdout, stderr) {
  const output = [
    "Rapfi 실행 단계: " + stage,
    "오류: " + errorText(error),
    "최근 엔진 출력:",
    stdout.slice(-20).join("\n") || "(출력 없음)",
    "최근 오류 출력:",
    stderr.slice(-12).join("\n") || "(출력 없음)"
  ];

  return output.join("\n\n");
}

async function calculateMove(data) {
  loadEngineScript();

  let latestMove = null;
  let stage = "WASM 초기화";

  const stdoutLines = [];
  const stderrLines = [];

  const ai = await self.Rapfi({
    noExitRuntime: true,

    locateFile: file =>
      ENGINE_BASE + file,

    onReceiveStdout: line => {
      const raw = String(line || "").trim();

      if (!raw) return;

      stdoutLines.push(raw);

      const move = parseMove(raw);

      if (move) {
        latestMove = move;
      }
    },

    print: line => {
      const raw = String(line || "").trim();

      if (raw) stdoutLines.push(raw);
    },

    printErr: line => {
      const raw = String(line || "").trim();

      if (raw) stderrLines.push(raw);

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

  if (!ai || typeof ai.sendCommand !== "function") {
    throw new Error(
      "Rapfi 초기화는 끝났지만 sendCommand를 찾을 수 없습니다."
    );
  }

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

  function runCommand(command, label) {
    stage = label;

    try {
      ai.sendCommand(command);
      return false;

    } catch (error) {
      if (isNormalExit(error)) {
        if (latestMove) {
          return true;
        }

        throw new Error(
          sendDiagnostic(
            stage + " 단계에서 exit(0) 발생",
            error,
            stdoutLines,
            stderrLines
          )
        );
      }

      throw new Error(
        sendDiagnostic(
          stage,
          error,
          stdoutLines,
          stderrLines
        )
      );
    }
  }

  try {
    if (runCommand("START 15", "START 15")) {
      return latestMove;
    }

    if (runCommand("INFO rule 4", "렌주 규칙 설정")) {
      return latestMove;
    }

    if (
      runCommand(
        "INFO timeout_turn " + timeout,
        "계산 시간 설정"
      )
    ) {
      return latestMove;
    }

    if (runCommand("BOARD", "BOARD 초기화")) {
      return latestMove;
    }

    for (let i = 0; i < moves.length; i++) {
      const move = moves[i];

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
          "대국 기록에 잘못된 좌표가 있습니다. 기록 번호: " +
          (i + 1)
        );
      }

      const command = x + "," + y + "," + player;

      if (
        runCommand(
          command,
          "대국 기록 입력 " + (i + 1) + "번째 수"
        )
      ) {
        return latestMove;
      }
    }

    const exited = runCommand(
      "DONE",
      "DONE 검색 실행"
    );

    if (exited && latestMove) {
      return latestMove;
    }

    if (!latestMove) {
      throw new Error(
        sendDiagnostic(
          "DONE 이후 착수 좌표 없음",
          new Error("엔진이 착수 좌표를 출력하지 않았습니다."),
          stdoutLines,
          stderrLines
        )
      );
    }

    return latestMove;

  } catch (error) {
    if (
      latestMove &&
      isNormalExit(error)
    ) {
      return latestMove;
    }

    throw error;
  }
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
        message: errorText(error)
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

    if (!move) {
      throw new Error(
        "엔진에서 착수 좌표를 받지 못했습니다."
      );
    }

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
      message: errorText(error)
    });

  } finally {
    busy = false;
  }
};
