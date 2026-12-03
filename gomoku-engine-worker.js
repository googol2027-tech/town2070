
/* TOWN 2070 — Rapfi Renju Worker
 * Only accepts coordinates printed during the actual DONE search.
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

  const parts = [
    error.message || String(error)
  ];

  if (error.stack) parts.push(error.stack);

  return parts.join("\n");
}

function isNormalExit(error) {
  return !!error && (
    error.status === 0 ||
    /Program terminated with exit\(0\)/i.test(errorText(error))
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
      throw new Error("Rapfi JS 로더를 찾을 수 없습니다.");
    }

    loaderReady = true;
  } catch (error) {
    loaderError = errorText(error);
    throw error;
  }
}

async function calculateMove(data) {
  loadEngineScript();

  let latestMove = null;
  let acceptingMoveOutput = false;
  let stage = "WASM 초기화";

  const stdoutLines = [];
  const stderrLines = [];

  const ai = await self.Rapfi({
    noExitRuntime: true,

    locateFile: file => ENGINE_BASE + file,

    onReceiveStdout: line => {
      const raw = String(line || "").trim();
      if (!raw) return;

      stdoutLines.push(raw);

      // 실제 DONE 검색 중에 출력된 좌표만 착수로 인정
      if (acceptingMoveOutput) {
        const move = parseMove(raw);

        if (move) {
          latestMove = move;
        }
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
      "Rapfi 초기화 후 sendCommand를 찾을 수 없습니다."
    );
  }

  const timeout = Math.max(
    500,
    Math.min(30000, Number(data.timeout) || 4200)
  );

  const moves = Array.isArray(data.moves)
    ? data.moves
    : [];

  function diagnostic(label, error) {
    return [
      "Rapfi 실행 단계: " + label,
      "오류: " + errorText(error),
      "최근 엔진 출력:",
      stdoutLines.slice(-20).join("\n") || "(출력 없음)",
      "최근 오류 출력:",
      stderrLines.slice(-12).join("\n") || "(출력 없음)"
    ].join("\n\n");
  }

  function command(commandText, label) {
    stage = label;

    try {
      ai.sendCommand(commandText);
    } catch (error) {
      throw new Error(diagnostic(label, error));
    }
  }

  command("START 15", "START 15");
  command("INFO rule 4", "렌주 규칙 설정");
  command(
    "INFO timeout_turn " + timeout,
    "계산 시간 설정"
  );
  command("BOARD", "BOARD 초기화");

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
        "잘못된 대국 기록입니다. " + (i + 1) + "번째 수"
      );
    }

    command(
      x + "," + y + "," + player,
      "대국 기록 입력 " + (i + 1) + "번째 수"
    );
  }

  // 이 시점부터 출력되는 좌표만 AI의 새 착수로 인정
  acceptingMoveOutput = true;
  stage = "DONE 검색 실행";

  try {
    ai.sendCommand("DONE");
  } catch (error) {
    if (!isNormalExit(error)) {
      throw new Error(diagnostic(stage, error));
    }

    // Emscripten의 정상 종료 예외라도 착수가 확보됐다면 사용
    if (!latestMove) {
      throw new Error(diagnostic(
        "DONE 중 exit(0), 착수 좌표 없음",
        error
      ));
    }
  }

  if (!latestMove) {
    throw new Error(diagnostic(
      "DONE 완료 후 착수 좌표 없음",
      new Error("검색 중 유효한 x,y 좌표가 출력되지 않았습니다.")
    ));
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
