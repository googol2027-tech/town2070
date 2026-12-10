
/* TOWN 2070 — Rapfi Renju Worker
 * Rapfi WASM worker with batch BOARD input.
 */
"use strict";

const ENGINE_BASE =
  "https://quhppvskgbnvngqmlijj.supabase.co/storage/v1/object/public/gomoku-engine/";

// Cache the large immutable assets inside the dedicated engine Worker itself.
// This avoids relying on whether a page's Service Worker intercepts Worker fetches.
const ENGINE_CACHE_NAME = "town2070-rapfi-worker-assets-v1";
const ENGINE_FILES = [
  "rapfi-single-simd128.js",
  "rapfi-single-simd128.wasm",
  "rapfi-single-simd128.data"
];
const engineAssetUrls = new Map();
const engineAssetObjectUrls = new Map();

const ENGINE_DB_NAME = "town2070-rapfi-assets";
const ENGINE_DB_STORE = "files";

function openEngineDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(ENGINE_DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(ENGINE_DB_STORE)) {
        db.createObjectStore(ENGINE_DB_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("IndexedDB 열기 실패"));
  });
}

async function readEngineBlob(db, file) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ENGINE_DB_STORE, "readonly");
    const request = tx.objectStore(ENGINE_DB_STORE).get(file);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error || new Error("IndexedDB 읽기 실패"));
  });
}

async function writeEngineBlob(db, file, blob) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ENGINE_DB_STORE, "readwrite");
    tx.objectStore(ENGINE_DB_STORE).put(blob, file);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("IndexedDB 저장 실패"));
    tx.onabort = () => reject(tx.error || new Error("IndexedDB 저장 중단"));
  });
}

async function loadCachedEngineAssets() {
  if (typeof URL.createObjectURL !== "function") {
    throw new Error("이 브라우저는 엔진 파일을 불러오는 기능을 지원하지 않습니다.");
  }

  let cache = null;
  try {
    if ("caches" in self) cache = await caches.open(ENGINE_CACHE_NAME);
  } catch (error) {
    self.postMessage({type:"log",message:"Cache Storage 열기 실패, IndexedDB 대체 저장소 사용: " + (error.message || error)});
  }

  let db = null;
  try {
    db = await openEngineDb();
  } catch (error) {
    self.postMessage({type:"log",message:"IndexedDB 열기 실패: " + (error.message || error)});
  }

  await Promise.all(ENGINE_FILES.map(async file => {
    const url = ENGINE_BASE + file;
    let blob = null;

    if (cache) {
      try {
        const cached = await cache.match(url);
        if (cached) blob = await cached.blob();
      } catch (error) {
        self.postMessage({type:"log",message:"Cache Storage 읽기 실패 (" + file + "): " + (error.message || error)});
      }
    }

    if (!blob && db) {
      try {
        blob = await readEngineBlob(db, file);
      } catch (error) {
        self.postMessage({type:"log",message:"IndexedDB 읽기 실패 (" + file + "): " + (error.message || error)});
      }
    }

    if (!blob) {
      const response = await fetch(url, { cache: "no-store" });
      if (!response || !response.ok) {
        throw new Error("Rapfi 파일 다운로드 실패: " + file + " (HTTP " + (response ? response.status : "응답 없음") + ")");
      }

      blob = await response.blob();
      if (!blob.size) throw new Error("Rapfi 다운로드 파일이 비어 있습니다: " + file);

      // Cache.put can fail on some browser/server response combinations.
      // Never fail AI initialization for that optional cache write.
      if (cache) {
        try {
          await cache.put(url, new Response(blob, {
            headers: {"Content-Type": blob.type || "application/octet-stream"}
          }));
        } catch (error) {
          self.postMessage({type:"log",message:"Cache Storage 저장 실패 (" + file + "), IndexedDB로 전환: " + (error.message || error)});
        }
      }

      if (db) {
        try {
          await writeEngineBlob(db, file, blob);
        } catch (error) {
          self.postMessage({type:"log",message:"IndexedDB 저장 실패 (" + file + "): " + (error.message || error)});
        }
      }
    }

    const objectUrl = URL.createObjectURL(blob);
    engineAssetUrls.set(file, objectUrl);
    engineAssetObjectUrls.set(file, objectUrl);
  }));

  if (db) db.close();
}

function engineAssetUrl(file) {
  const name = String(file || "").split("/").pop();
  return engineAssetUrls.get(name) || (ENGINE_BASE + file);
}

let loaderReady = false;
let loaderError = "";
let busy = false;
let engineInstance = null;
let enginePromise = null;
let activeOutput = null;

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

async function loadEngineScript() {
  if (loaderError) throw new Error(loaderError);
  if (loaderReady) return;

  let cachedAssetsReady = false;

  try {
    await loadCachedEngineAssets();
    cachedAssetsReady = ENGINE_FILES.every(file => engineAssetUrls.has(file));
  } catch (error) {
    // Pre-fetching is an optimization, not a prerequisite for the engine.
    // Restore the original direct-loading path if fetch/CORS/network access
    // or either browser storage API fails.
    self.postMessage({
      type:"log",
      message:"Rapfi 사전 캐시 로딩 실패. 기존 네트워크 로딩으로 전환합니다: " + errorText(error)
    });
  }

  try {
    const loaderUrl = cachedAssetsReady
      ? engineAssetUrl("rapfi-single-simd128.js")
      : ENGINE_BASE + "rapfi-single-simd128.js";

    importScripts(loaderUrl);

    if (typeof self.Rapfi !== "function") {
      throw new Error("Rapfi JS 로더를 찾을 수 없습니다.");
    }

    loaderReady = true;
  } catch (error) {
    loaderError = errorText(error);
    throw error;
  }
}

function ensureEngineInstance() {
  if (engineInstance) return Promise.resolve(engineInstance);
  if (enginePromise) return enginePromise;

  enginePromise = (async () => {
    await loadEngineScript();

    const ai = await self.Rapfi({
      noExitRuntime: true,
      locateFile: file => engineAssetUrl(file),

      onReceiveStdout: line => {
        const raw = String(line || "").trim();
        if (!raw || !activeOutput) return;
        activeOutput.stdoutLines.push(raw);

        if (activeOutput.acceptingMoveOutput) {
          const move = parseMove(raw);
          if (move) activeOutput.latestMove = move;
        }
      },

      print: line => {
        const raw = String(line || "").trim();
        if (raw && activeOutput) activeOutput.stdoutLines.push(raw);
      },

      printErr: line => {
        const raw = String(line || "").trim();
        if (raw && activeOutput) activeOutput.stderrLines.push(raw);
        self.postMessage({type:"log",message:raw});
      },

      onAbort: reason => {
        if (activeOutput) {
          activeOutput.stderrLines.push(
            "WASM ABORT: " + String(reason || "unknown")
          );
        }
      }
    });

    if (!ai || typeof ai.sendCommand !== "function") {
      throw new Error("Rapfi 초기화 후 sendCommand를 찾을 수 없습니다.");
    }

    engineInstance = ai;
    return ai;
  })().catch(error => {
    enginePromise = null;
    throw error;
  });

  return enginePromise;
}

async function calculateMove(data) {
  const ai = await ensureEngineInstance();
  const output = {
    latestMove:null,
    acceptingMoveOutput:false,
    stdoutLines:[],
    stderrLines:[]
  };
  activeOutput = output;

  try {
    const timeout = Math.max(500,Math.min(30000,Number(data.timeout)||4200));
    const moves = Array.isArray(data.moves) ? data.moves : [];

    function diagnostic(label,error) {
      return [
        "Rapfi 실행 단계: " + label,
        "오류: " + errorText(error),
        "최근 엔진 출력:",
        output.stdoutLines.slice(-20).join("\n") || "(출력 없음)",
        "최근 오류 출력:",
        output.stderrLines.slice(-12).join("\n") || "(출력 없음)"
      ].join("\n\n");
    }

    function command(commandText,label) {
      try {
        ai.sendCommand(commandText);
      } catch (error) {
        throw new Error(diagnostic(label,error));
      }
    }

    // Reuse one WASM instance for this Worker lifetime.
    // START resets the position; it does not reload Rapfi or its NNUE data.
    command("START 15","START 15");
    command("INFO rule 4","렌주 규칙 설정");
    command("INFO timeout_turn " + timeout,"계산 시간 설정");

    const boardLines = [];
    const occupied = new Set();

    for (let i=0;i<moves.length;i++) {
      const move = moves[i];
      const x = Number(move.x);
      const y = Number(move.y);
      const player = Number(move.player);

      if (
        !Number.isInteger(x) || !Number.isInteger(y) ||
        x<0 || x>=15 || y<0 || y>=15 ||
        (player!==1 && player!==2)
      ) {
        throw new Error("잘못된 대국 기록입니다. " + (i+1) + "번째 수");
      }

      const key = x + "," + y;
      if (occupied.has(key)) {
        throw new Error("대국 기록에 중복된 착수 위치가 있습니다: " + key);
      }

      occupied.add(key);
      boardLines.push(x + "," + y + "," + player);
    }

    output.acceptingMoveOutput = true;

    if (boardLines.length===0) {
      try {
        ai.sendCommand("BEGIN");
      } catch (error) {
        if (!isNormalExit(error) || !output.latestMove) {
          throw new Error(diagnostic("빈 판 검색 실행",error));
        }
      }
    } else {
      const boardCommand = "BOARD\n" + boardLines.join("\n") + "\nDONE";
      try {
        ai.sendCommand(boardCommand);
      } catch (error) {
        if (!isNormalExit(error) || !output.latestMove) {
          throw new Error(diagnostic("대국 기록 일괄 입력 및 검색",error));
        }
      }
    }

    if (!output.latestMove) {
      throw new Error(diagnostic(
        "검색 완료 후 착수 좌표 없음",
        new Error("유효한 착수 좌표가 출력되지 않았습니다.")
      ));
    }

    if (occupied.has(output.latestMove.x + "," + output.latestMove.y)) {
      throw new Error(
        "Rapfi가 이미 놓인 위치를 반환했습니다: " +
        output.latestMove.x + "," + output.latestMove.y
      );
    }

    return output.latestMove;
  } finally {
    activeOutput = null;
  }
}

self.onmessage = async event => {
  const data = event.data || {};

  if (data.type === "init") {
    try {
      await ensureEngineInstance();
      self.postMessage({type:"ready"});
    } catch (error) {
      self.postMessage({
        type:"error",
        requestId:0,
        message:errorText(error)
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
