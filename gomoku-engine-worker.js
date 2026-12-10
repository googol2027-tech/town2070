
/* TOWN 2070 — Rapfi Renju Worker
 * Rapfi WASM worker with batch BOARD input.
 */
"use strict";

const ENGINE_BASE =
  "https://quhppvskgbnvngqmlijj.supabase.co/storage/v1/object/public/gomoku-engine/";

// Immutable Rapfi runtime assets required by the advanced engine.
const ENGINE_FILES = [
  "rapfi-single-simd128.js",
  "rapfi-single-simd128.wasm",
  "rapfi-single-simd128.data"
];

// The dedicated engine Worker owns the single persistent IndexedDB asset store.
const engineAssetUrls = new Map();
const engineAssetObjectUrls = new Map();

const ENGINE_DB_NAME = "town2070-rapfi-assets";
const ENGINE_DB_STORE = "files";
const RAPFI_WORKER_BUILD = "2026-12-11-diagnostic6";

// Track the exact asset-loading phase and URL behind browser "Failed to fetch".
let rapfiLoadStage = "워커 시작";
const nativeWorkerFetch = self.fetch.bind(self);
self.fetch = async (input, init) => {
  const requestedUrl = typeof input === "string" ? input :
    (input && input.url ? input.url : String(input));
  try {
    return await nativeWorkerFetch(input, init);
  } catch (error) {
    throw new Error(
      "Rapfi 네트워크 요청 실패 [" + rapfiLoadStage + "] URL: " +
      requestedUrl + " / 원인: " + (error && error.message ? error.message : String(error))
    );
  }
};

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

async function deleteEngineBlob(db, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ENGINE_DB_STORE, "readwrite");
    tx.objectStore(ENGINE_DB_STORE).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("IndexedDB 임시 파일 삭제 실패"));
    tx.onabort = () => reject(tx.error || new Error("IndexedDB 임시 파일 삭제 중단"));
  });
}

async function fetchEngineResponse(url, init, file, phase) {
  let lastError = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      rapfiLoadStage = phase + " (" + attempt + "/3): " + file;
      const response = await fetch(url, init);
      if (response && response.ok) return response;
      const status = response ? response.status : "응답 없음";
      if (status !== 429 && status < 500) {
        throw new Error("HTTP " + status + " (" + file + ")");
      }
      lastError = new Error("HTTP " + status + " (" + file + ")");
    } catch (error) {
      lastError = error;
    }
    if (attempt < 3) {
      await new Promise(resolve => setTimeout(resolve, attempt * 800));
    }
  }
  throw new Error("Rapfi 다운로드 3회 실패: " + file + " / " +
    (lastError && lastError.message ? lastError.message : String(lastError)));
}

async function downloadEngineAsset(db, file) {
  const url = ENGINE_BASE + file;
  const chunkSize = 8 * 1024 * 1024;
  const fallbackSize = 1024 * 1024;
  const partialPrefix = "__rapfi_partial__" + file + "__";
  const chunks = [];

  for (let index = 0; ; index++) {
    const start = index * chunkSize;
    const end = start + chunkSize - 1;
    const partialKey = partialPrefix + index;
    let chunk = await readEngineBlob(db, partialKey);

    if (chunk && (chunk.size < 1 || chunk.size > chunkSize)) {
      await deleteEngineBlob(db, partialKey);
      chunk = null;
    }

    if (!chunk) {
      let response = null;
      let lastError = null;
      let reachedEnd = false;
      let fatalResponseError = false;

      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          rapfiLoadStage = "최초 설치 분할 다운로드 " + (index + 1) +
            " (" + attempt + "/3): " + file;
          response = await fetch(url, {
            headers:{Range:"bytes=" + start + "-" + end},
            cache:"default"
          });

          if (response.status === 416) {
            try { if (response.body) await response.body.cancel(); } catch (_) {}
            reachedEnd = true;
            break;
          }
          if (response.status === 206) break;

          const status = response.status;
          try { if (response.body) await response.body.cancel(); } catch (_) {}
          response = null;
          lastError = new Error(status === 200
            ? "서버가 Range 대신 전체 파일(HTTP 200)을 반환했습니다. 전체 다운로드는 차단했습니다."
            : "Rapfi 분할 다운로드 HTTP " + status);
          fatalResponseError = status < 500 && status !== 429;
          if (fatalResponseError) break;
        } catch (error) {
          response = null;
          lastError = error;
        }
        if (attempt < 3) {
          await new Promise(resolve => setTimeout(resolve, attempt * 800));
        }
      }

      if (reachedEnd) break;
      if (fatalResponseError) {
        throw new Error("Rapfi 분할 다운로드 중단 [" + file + "]: " +
          (lastError && lastError.message ? lastError.message : "재시도 불가 응답"));
      }

      if (response && response.status === 206) {
        try {
          chunk = await response.blob();
        } catch (error) {
          // A 206 response can still fail while its body is being streamed.
          // Treat that as a transport failure and use the resumable 1 MiB path.
          lastError = new Error("Rapfi 분할 응답 본문 읽기 실패: " +
            (error && error.message ? error.message : String(error)));
          chunk = null;
        }
      }
      if (!chunk) {
        // Persist each 1 MiB range independently. A failed body read retries
        // the complete request, not the already-consumed Response object.
        const fallbackChunks = [];
        let reachedFileEnd = false;

        for (let subIndex = 0, subStart = start;
             subStart <= end;
             subIndex++, subStart += fallbackSize) {
          const subEnd = Math.min(end, subStart + fallbackSize - 1);
          const subKey = partialKey + "__sub__" + subIndex;
          const expectedSize = subEnd - subStart + 1;
          let subBlob = await readEngineBlob(db, subKey);

          if (subBlob && (subBlob.size < 1 || subBlob.size > expectedSize)) {
            await deleteEngineBlob(db, subKey);
            subBlob = null;
          }

          if (!subBlob) {
            let subError = null;
            let subComplete = false;
            let subReachedEnd = false;

            for (let subAttempt = 1; subAttempt <= 3; subAttempt++) {
              let subResponse = null;
              try {
                rapfiLoadStage = "최초 설치 소분할 재시도 " + (index + 1) +
                  "." + (subIndex + 1) + " (" + subAttempt + "/3): " + file;
                subResponse = await fetch(url, {
                  headers:{Range:"bytes=" + subStart + "-" + subEnd},
                  cache:"no-store"
                });

                if (subResponse.status === 416) {
                  try { if (subResponse.body) await subResponse.body.cancel(); } catch (_) {}
                  subReachedEnd = true;
                  break;
                }
                if (subResponse.status !== 206) {
                  const status = subResponse.status;
                  try { if (subResponse.body) await subResponse.body.cancel(); } catch (_) {}
                  subError = new Error("Rapfi 소분할 다운로드 HTTP " + status);
                  if (status < 500 && status !== 429) break;
                } else {
                  // Read and validate the body inside the retry loop. If blob()
                  // fails, the next attempt issues a fresh Range request.
                  const candidate = await subResponse.blob();
                  const contentRange = subResponse.headers &&
                    subResponse.headers.get("Content-Range");
                  const rangeMatch = contentRange &&
                    /^bytes\\s+(\\d+)-(\\d+)\\/(\\d+|\\*)$/i.exec(contentRange);

                  if (!rangeMatch || Number(rangeMatch[1]) !== subStart) {
                    throw new Error("Rapfi 소분할 Content-Range 불일치: " +
                      (contentRange || "헤더 없음"));
                  }

                  const actualEnd = Number(rangeMatch[2]);
                  const actualSize = actualEnd - subStart + 1;
                  if (!candidate || candidate.size !== actualSize ||
                      actualSize < 1 || actualSize > expectedSize) {
                    throw new Error("Rapfi 소분할 크기 불일치 [" + subStart + "-" +
                      subEnd + "]: 예상 최대 " + expectedSize + ", 실제 " +
                      (candidate ? candidate.size : 0));
                  }

                  if (actualSize < expectedSize) {
                    const total = rangeMatch[3] === "*" ? null : Number(rangeMatch[3]);
                    if (total !== actualEnd + 1) {
                      throw new Error("Rapfi 소분할 응답이 요청 범위보다 짧습니다.");
                    }
                    reachedFileEnd = true;
                  }

                  await writeEngineBlob(db, subKey, candidate);
                  subBlob = candidate;
                  subComplete = true;
                  break;
                }
              } catch (error) {
                subError = error;
              }

              if (subAttempt < 3) {
                await new Promise(resolve => setTimeout(resolve, subAttempt * 800));
              }
            }

            if (!subComplete) {
              if (subReachedEnd) {
                reachedFileEnd = true;
                break;
              }
              throw new Error("Rapfi 소분할 다운로드 실패 [" + subStart + "-" +
                subEnd + "]: " + (subError && subError.message
                  ? subError.message : "응답 없음"));
            }
          }

          if (subBlob) fallbackChunks.push(subBlob);
          if (reachedFileEnd) break;
        }

        if (!fallbackChunks.length) {
          throw new Error("Rapfi 소분할 응답이 비어 있습니다: " + file +
            " (분할 " + (index + 1) + ")");
        }

        chunk = new Blob(fallbackChunks, {type:"application/octet-stream"});
        for (let subIndex = 0; subIndex < fallbackChunks.length; subIndex++) {
          await deleteEngineBlob(db, partialKey + "__sub__" + subIndex);
        }
      }
      if (!chunk || chunk.size < 1 || chunk.size > chunkSize) {
        throw new Error("Rapfi 분할 파일 크기 검증 실패: " + file +
          " (받은 크기 " + (chunk ? chunk.size : 0) + ")");
      }
      await writeEngineBlob(db, partialKey, chunk);
    }

    chunks.push(chunk);
    if (chunk.size < chunkSize) break;
  }

  if (!chunks.length) {
    throw new Error("Rapfi 서버가 빈 엔진 파일을 반환했습니다: " + file);
  }

  const completeBlob = new Blob(chunks, {type:"application/octet-stream"});
  await writeEngineBlob(db, file, completeBlob);
  for (let index = 0; index < chunks.length; index++) {
    await deleteEngineBlob(db, partialPrefix + index);
  }
  return completeBlob;
}
async function readEngineInstallMeta(db) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ENGINE_DB_STORE, "readonly");
    const request = tx.objectStore(ENGINE_DB_STORE).get("__rapfi_install_meta__");
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error || new Error("Rapfi 설치 정보 읽기 실패"));
  });
}

async function writeEngineInstallMeta(db, meta) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ENGINE_DB_STORE, "readwrite");
    tx.objectStore(ENGINE_DB_STORE).put(meta, "__rapfi_install_meta__");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("Rapfi 설치 정보 저장 실패"));
    tx.onabort = () => reject(tx.error || new Error("Rapfi 설치 정보 저장 중단"));
  });
}

async function sha256Blob(blob) {
  if (!self.crypto || !self.crypto.subtle) {
    throw new Error("이 브라우저에서는 엔진 파일 무결성을 확인할 수 없습니다.");
  }
  const digest = await self.crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function loadCachedEngineAssets() {
  if (typeof URL.createObjectURL !== "function") {
    throw new Error("이 브라우저는 엔진 파일을 불러오는 기능을 지원하지 않습니다.");
  }

  rapfiLoadStage = "IndexedDB 설치 정보 확인";
  const db = await openEngineDb();
  try {
    const installMeta = await readEngineInstallMeta(db);
    const isInstalled = !!(installMeta && installMeta.complete === true);

    // 설치 완료 표시가 있으면 네트워크 요청을 절대 하지 않는다.
    // 파일 누락/변조/손상 시 재다운로드 대신 즉시 실패시킨다.
    if (isInstalled) {
      for (const file of ENGINE_FILES) {
        const blob = await readEngineBlob(db, file);
        const expected = installMeta.files && installMeta.files[file];
        if (!blob || !blob.size || !expected ||
            blob.size !== expected.size ||
            await sha256Blob(blob) !== expected.sha256) {
          throw new Error("설치된 Rapfi 파일이 없거나 손상되었습니다: " + file +
            ". 자동 재다운로드는 차단했습니다. 브라우저 저장 공간을 확인해야 합니다.");
        }
        const objectUrl = URL.createObjectURL(blob);
        engineAssetUrls.set(file, objectUrl);
        engineAssetObjectUrls.set(file, objectUrl);
      }
      return;
    }

    // 최초 설치 단계에서만 누락된 파일을 내려받는다.
    // 각 파일은 저장 후 다시 읽고 해시까지 확인한다.
    const verifiedFiles = {};
    for (const file of ENGINE_FILES) {
      let blob = await readEngineBlob(db, file);
      if (!blob || !blob.size) {
        rapfiLoadStage = "최초 설치 파일 다운로드: " + file;
        blob = await downloadEngineAsset(db, file);
        if (!blob || !blob.size) throw new Error("Rapfi 다운로드 파일이 비어 있습니다: " + file);
        rapfiLoadStage = "IndexedDB 파일 저장: " + file;
        await writeEngineBlob(db, file, blob);
        blob = await readEngineBlob(db, file);
        if (!blob || !blob.size) {
          throw new Error("Rapfi 파일 영구 저장 검증 실패: " + file);
        }
      }

      verifiedFiles[file] = {
        size: blob.size,
        sha256: await sha256Blob(blob)
      };
      const objectUrl = URL.createObjectURL(blob);
      engineAssetUrls.set(file, objectUrl);
      engineAssetObjectUrls.set(file, objectUrl);
    }

    // 모든 파일의 영구 저장 및 해시 검증을 마친 뒤에만 설치 완료로 기록한다.
    await writeEngineInstallMeta(db, {
      complete: true,
      version: 1,
      files: verifiedFiles
    });

    const savedMeta = await readEngineInstallMeta(db);
    if (!savedMeta || savedMeta.complete !== true) {
      throw new Error("Rapfi 최초 설치 완료 정보를 저장하지 못했습니다.");
    }
  } finally {
    db.close();
  }
}

function engineAssetUrl(file) {
  const name = String(file || "").split("/").pop();
  const cachedUrl = engineAssetUrls.get(name);
  if (!cachedUrl) {
    throw new Error("엔진 파일이 로컬 캐시에 없습니다: " + name + ". 원격 우회 다운로드는 차단했습니다.");
  }
  return cachedUrl;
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

  try {
    await loadCachedEngineAssets();

    const missing = ENGINE_FILES.filter(file => !engineAssetUrls.has(file));
    if (missing.length) {
      throw new Error("엔진 캐시에 없는 파일: " + missing.join(", "));
    }

    rapfiLoadStage = "로컬 JS 로더 실행";
    // Always execute the JS loader from the verified local blob URL.
    // Never fall back to direct network importScripts().
    importScripts(engineAssetUrl("rapfi-single-simd128.js"));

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

    rapfiLoadStage = "WASM 및 NNUE 데이터 초기화";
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

    rapfiLoadStage = "Rapfi 엔진 준비 완료";
    engineInstance = ai;
    return ai;
  })().catch(error => {
    enginePromise = null;
    const detail = errorText(error);
    const wrapped = new Error(
      "Rapfi 초기화 실패 [" + rapfiLoadStage + "]\\n" + detail
    );
    wrapped.stack = wrapped.message + (error && error.stack
      ? "\\n원본 스택:\\n" + error.stack
      : "");
    throw wrapped;
  });

  return enginePromise;
}

async function calculateMove(data) {
  rapfiLoadStage = "Rapfi 수 계산";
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
      rapfiLoadStage = "Rapfi 명령 실행: " + label;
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
      rapfiLoadStage = "Rapfi 명령 실행: 빈 판 검색";
      try {
        ai.sendCommand("BEGIN");
      } catch (error) {
        if (!isNormalExit(error) || !output.latestMove) {
          throw new Error(diagnostic("빈 판 검색 실행",error));
        }
      }
    } else {
      rapfiLoadStage = "Rapfi 명령 실행: 대국 기록 입력 및 검색";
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
  } catch (error) {
    const detail = errorText(error);
    if (detail.includes("Rapfi 실행 단계:")) throw error;
    const diagnostic = [
      "Rapfi 실행 실패 단계: " + rapfiLoadStage,
      "원본 오류:",
      detail,
      "최근 엔진 출력:",
      output.stdoutLines.slice(-20).join("\n") || "(출력 없음)",
      "최근 오류 출력:",
      output.stderrLines.slice(-12).join("\n") || "(출력 없음)"
    ].join("\n\n");
    const wrapped = new Error(diagnostic);
    wrapped.stack = wrapped.message + (error && error.stack
      ? "\n원본 스택:\n" + error.stack
      : "");
    throw wrapped;
  } finally {
    activeOutput = null;
  }
}

self.onmessage = async event => {
  const data = event.data || {};

  if (data.type === "init") {
    try {
      await ensureEngineInstance();
      self.postMessage({type:"ready", build:RAPFI_WORKER_BUILD});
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
