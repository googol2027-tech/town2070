/*
 * TOWN 2070 Rapfi WebAssembly worker
 * Rapfi v0.1.0 browser build: https://github.com/brianhliou/rapfi-wasm
 * Rapfi is GPL-3.0; bundled networks/configs are CC0-1.0.
 */
'use strict';

const RAPFI_BASE = 'https://github.com/brianhliou/rapfi-wasm/releases/download/v0.1.0/';
let engine = null;
let loading = null;
let activeRequest = 0;

function postError(message, requestId) {
  self.postMessage({ type: 'error', message: String(message || '엔진 오류'), requestId });
}

async function loadEngine() {
  if (engine) return engine;
  if (loading) return loading;
  loading = (async () => {
    try {
      importScripts(RAPFI_BASE + 'rapfi-single-simd128.js');
      if (typeof self.Rapfi !== 'function') throw new Error('Rapfi WebAssembly 로더를 찾을 수 없습니다.');
      engine = await self.Rapfi({
        locateFile: file => RAPFI_BASE + file,
        onReceiveStdout: line => {
          const value = String(line || '').trim();
          const match = value.match(/^\s*(\d+)\s*,\s*(\d+)\s*$/);
          if (match) {
            self.postMessage({ type: 'move', x: Number(match[1]), y: Number(match[2]), requestId: activeRequest });
          }
        },
        printErr: line => self.postMessage({ type: 'log', message: String(line) })
      });
      engine.sendCommand('START 15');
      engine.sendCommand('INFO rule 4');
      self.postMessage({ type: 'ready' });
      return engine;
    } catch (error) {
      loading = null;
      engine = null;
      throw error;
    }
  })();
  return loading;
}

self.onmessage = async event => {
  const data = event.data || {};
  if (data.type === 'init') {
    try { await loadEngine(); }
    catch (error) { postError(error && error.message ? error.message : error); }
    return;
  }
  if (data.type !== 'move') return;
  activeRequest = data.requestId;
  try {
    const ai = await loadEngine();
    const timeout = Math.max(500, Math.min(15000, Number(data.timeout) || 3000));
    ai.sendCommand('INFO timeout_turn ' + timeout);
    ai.sendCommand('BOARD');
    for (const move of (Array.isArray(data.moves) ? data.moves : [])) {
      ai.sendCommand(`${move.x},${move.y},${move.player}`);
    }
    ai.sendCommand('DONE');
  } catch (error) {
    postError(error && error.message ? error.message : error, data.requestId);
  }
};
