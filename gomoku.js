
/* TOWN 2070 — Renju Gomoku module
 * Beginner tactical safety revision.
 * Beginner / Intermediate: local strategic AI.
 * Advanced: Rapfi NNUE engine.
 */
(() => {
  "use strict";

  if (window.__town2070GomokuLoaded) return;
  window.__town2070GomokuLoaded = true;

  const SIZE = 15;
  const EMPTY = 0, BLACK = 1, WHITE = 2;

  // Register the engine cache worker as soon as the Gomoku module loads.
  // Waiting is bounded: if service-worker control is unavailable, Rapfi still starts normally.
  const engineServiceWorkerReady = (() => {
    if (!("serviceWorker" in navigator)) return Promise.resolve(false);

    return navigator.serviceWorker.register("/town2070-sw.js", {scope:"/", updateViaCache:"none"})
      .then(async registration => {
        await Promise.race([
          navigator.serviceWorker.ready,
          new Promise(resolve => setTimeout(resolve, 1800))
        ]);

        if (!navigator.serviceWorker.controller) {
          await Promise.race([
            new Promise(resolve => {
              navigator.serviceWorker.addEventListener("controllerchange", resolve, {once:true});
            }),
            new Promise(resolve => setTimeout(resolve, 1800))
          ]);
        }

        return !!navigator.serviceWorker.controller;
      })
      .catch(error => {
        console.warn("Rapfi service worker registration skipped:", error);
        return false;
      });
  })();

  const state = {
    board: Array.from({ length: SIZE }, () => Array(SIZE).fill(EMPTY)),
    turn: BLACK,
    over: false,
    busy: false,
    citizen: null,
    level: "advanced",
    moveCount: 0,
    history: [],
    chatHistory: [],
    lastMove: null
  };

  const townCitizens = (() => {
    try {
      return Array.isArray(citizens) ? citizens : [];
    } catch (_) {
      return [];
    }
  })();

  const byId = id => document.getElementById(id);
  const MODERATION_STORAGE_KEY = "town2070_moderation_v1";
  const VISITOR_STORAGE_KEY = "town2070_visitor_id_v1";
  function getVisitorId() {
    try {
      let id = localStorage.getItem(VISITOR_STORAGE_KEY);
      if (!id) {
        id = crypto.randomUUID();
        localStorage.setItem(VISITOR_STORAGE_KEY, id);
      }
      return id;
    } catch (_) {
      return crypto.randomUUID();
    }
  }
  function getSharedModerationState() {
    try {
      const value = JSON.parse(localStorage.getItem(MODERATION_STORAGE_KEY) || "{}");
      if (Date.now() - (Number(value.updatedAt) || Date.now()) > 86400000) return {count:0,blockedUntil:0};
      return {count:Number(value.count)||0,blockedUntil:Number(value.blockedUntil)||0};
    } catch (_) {
      return {count:0,blockedUntil:0};
    }
  }
  function saveSharedModerationState(value) {
    try { localStorage.setItem(MODERATION_STORAGE_KEY, JSON.stringify({...value,updatedAt:Date.now()})); } catch (_) {}
  }
  function showGomokuModerationLock(until, input, notice) {
    const send = byId("gmChatSend");
    input.disabled = true;
    send.disabled = true;
    notice.classList.remove("hidden");
    notice.hidden = false;
    const update = () => {
      const left = Math.max(0, Math.ceil((until-Date.now())/1000));
      if (!left) {
        notice.textContent = "대화를 다시 이용할 수 있습니다.";
        input.disabled = false;
        send.disabled = false;
        const state = getSharedModerationState();
        state.blockedUntil = 0;
        saveSharedModerationState(state);
        return;
      }
      notice.textContent = "채팅 제한 중 · " + Math.floor(left/60) + "분 " + (left%60) + "초 후 다시 이용할 수 있습니다.";
      setTimeout(update,1000);
    };
    update();
  }

  const escapeHTML = value =>
    String(value ?? "").replace(/[&<>"']/g, ch =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
      })[ch]
    );

  const style = document.createElement("style");

  style.textContent = `
    #gomokuPage .gm-layout{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(270px,.8fr);gap:14px}
    #gomokuPage .gm-board-wrap{background:#f5f0e5;border:1px solid #e1d5bf;border-radius:15px;padding:10px;max-width:720px;margin:auto}
    #gomokuPage canvas{display:block;width:100%;height:auto;touch-action:manipulation;cursor:crosshair}
    #gomokuPage .gm-controls{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:12px 0}
    #gomokuPage select,#gomokuPage input{font:inherit;border:1px solid var(--line);border-radius:9px;padding:9px;background:white;color:var(--ink);min-width:0}
    #gomokuPage .gm-guide{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
    #gomokuPage .gm-guide-card{border:1px solid var(--line);border-radius:12px;padding:12px;background:#fff}
    #gomokuPage .gm-guide-card h4{margin:0 0 6px;font-size:13px}
    #gomokuPage .gm-guide-card p{margin:0;color:#64737c;font-size:11px;line-height:1.65}
    #gomokuPage .gm-diagram{height:76px;border-radius:9px;background:#f4ead6;margin:8px 0;display:flex;align-items:center;justify-content:center;gap:7px;position:relative;overflow:hidden}
    #gomokuPage .gm-stone{width:19px;height:19px;border-radius:50%;display:inline-block;box-shadow:1px 2px 3px #0003}
    #gomokuPage .gm-stone.black{background:#20252a}
    #gomokuPage .gm-stone.white{background:#fff;border:1px solid #aaa}
    #gomokuPage .gm-ban{color:#c13f4e;font-weight:900;font-size:11px;margin-left:5px}
    #gomokuPage .gm-chat{display:flex;flex-direction:column;min-height:280px}
    #gomokuPage .gm-chat-log{height:250px;overflow:auto;padding:5px 0}
    #gomokuPage .gm-msg{background:#f0f4f6;border-radius:12px;padding:9px 11px;margin:8px 0;font-size:12px;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere}
    #gomokuPage .gm-msg.me{background:#e6f2f5;margin-left:14%}
    #gomokuPage .gm-msg b{display:block;font-size:10px;color:#45616c;margin-bottom:3px}
    #gomokuPage .gm-moderation-notice{margin:8px 0;padding:9px 11px;border:1px solid #e6a3a3;border-radius:9px;background:#fff1f1;color:#a32020;font-size:11px;line-height:1.6}
    #gomokuPage .gm-msg.moderated-blind span{color:#8b3030;font-weight:700}
    #gomokuPage .gm-chat-form{display:flex;gap:7px;border-top:1px solid var(--line);padding-top:10px}
    #gomokuPage .gm-chat-form input{flex:1;width:0}
    #gomokuPage .gm-status{font-size:12px;line-height:1.6;color:#53636d;background:#f5f8f9;border-radius:10px;padding:10px;margin:10px 0;white-space:pre-wrap;overflow-wrap:anywhere}
    #gomokuPage .gm-pill{display:inline-block;border-radius:30px;background:#edf4f6;color:#426b79;padding:5px 9px;font-size:10px;font-weight:700}
    #gomokuPage .gm-muted{font-size:11px;color:var(--muted);line-height:1.6}
    #gomokuPage .gm-actions{display:flex;gap:8px;flex-wrap:wrap}
    #gomokuPage .gm-primary{border:0;background:#1d596d;color:white;border-radius:9px;padding:10px 13px;font-size:12px;font-weight:700;cursor:pointer}
    #gomokuPage .gm-primary:disabled{opacity:.5;cursor:wait}
    #gomokuPage .gm-secondary{border:1px solid var(--line);background:#fff;border-radius:9px;padding:9px 12px;font-size:11px;cursor:pointer;color:#52616b}
    #gomokuPage .gm-hidden{display:none!important}
    @media(max-width:850px){#gomokuPage .gm-layout{grid-template-columns:1fr}}
    @media(max-width:560px){#gomokuPage .gm-guide{grid-template-columns:1fr}#gomokuPage .gm-board-wrap{padding:5px}}
  `;

  document.head.appendChild(style);

  const nav = document.createElement("button");
  nav.className = "nav";
  nav.dataset.page = "gomoku";
  nav.innerHTML = '<span>'+(window.town2070Icon?window.town2070Icon("board"):"")+'</span> 시민과 오목';

  const side = document.querySelector(".side");
  const note = side && side.querySelector(".side-note");

  if (side) side.insertBefore(nav, note || null);

  const page = document.createElement("section");
  page.className = "page";
  page.id = "gomokuPage";

  page.innerHTML = `
    <h2 class="page-title">시민과 렌주 오목</h2>
    <p class="page-desc">시민의 성격과 실력에 맞춰 대국하고, 돌을 두면서 자유롭게 대화할 수 있습니다.</p>

    <div class="panel" id="gmIntro">
      <div style="text-align:center;margin-bottom:14px">
        <div class="gm-pill">RENJU · QUICK GUIDE</div>
        <h2 style="font-size:25px;margin:10px 0 5px">다섯 수의 승부, 렌주</h2>
        <p class="gm-muted" style="margin:0">흑과 백은 서로 다른 규칙을 가지고 있습니다. 아래 그림으로 핵심 규칙을 확인해 보세요.</p>
      </div>

      <div class="gm-guide">
        <div class="gm-guide-card">
          <h4>① 승리 조건</h4>
          <div class="gm-diagram"><span class="gm-stone black"></span><span class="gm-stone black"></span><span class="gm-stone black"></span><span class="gm-stone black"></span><span class="gm-stone black"></span></div>
          <p>흑은 정확히 5개, 백은 5개 이상을 한 줄로 연결하면 승리합니다.</p>
        </div>
        <div class="gm-guide-card">
          <h4>② 흑의 장목 금지</h4>
          <div class="gm-diagram"><span class="gm-stone black"></span><span class="gm-stone black"></span><span class="gm-stone black"></span><span class="gm-stone black"></span><span class="gm-stone black"></span><span class="gm-stone black"></span><span class="gm-ban">금수</span></div>
          <p>흑은 6개 이상을 한 줄로 만들 수 없습니다. 백은 장목이어도 승리로 인정됩니다.</p>
        </div>
        <div class="gm-guide-card">
          <h4>③ 33 금수</h4>
          <div class="gm-diagram"><span class="gm-stone black"></span><span class="gm-stone black"></span><span class="gm-stone black"></span><span style="font-size:22px;color:#b9a88d">＋</span><span class="gm-stone black"></span><span class="gm-stone black"></span><span class="gm-stone black"></span><span class="gm-ban">금수</span></div>
          <p>한 수로 열린 삼을 두 방향에 동시에 만드는 수는 금수입니다.</p>
        </div>
        <div class="gm-guide-card">
          <h4>④ 44 금수</h4>
          <div class="gm-diagram"><span class="gm-stone black"></span><span class="gm-stone black"></span><span class="gm-stone black"></span><span class="gm-stone black"></span><span style="font-size:22px;color:#b9a88d">＋</span><span class="gm-stone black"></span><span class="gm-stone black"></span><span class="gm-stone black"></span><span class="gm-stone black"></span><span class="gm-ban">금수</span></div>
          <p>한 수로 사를 두 방향에 동시에 만드는 수는 금수입니다. 백에게는 33·44 금수가 적용되지 않습니다.</p>
        </div>
      </div>

      <div class="gm-status" style="margin-top:14px"><b>대국 기본 설정</b><br>15×15 판 · 내가 흑돌(선공) · 시민이 백돌(후공) · 흑의 33·44·장목 금수 적용</div>
      <div style="text-align:center"><button class="gm-primary" id="gmContinue">규칙을 이해했어요. 상대를 선택하기 →</button></div>
      <p class="gm-muted" style="text-align:center;margin:10px 0 0">※ 이 버전은 기본 렌주 규칙을 구현하며, 정식 대회용 개막 절차는 적용하지 않습니다.</p>
    </div>

    <div class="panel gm-hidden" id="gmSetup">
      <h3 style="margin:0 0 12px;font-size:16px">대국 준비</h3>
      <div class="gm-controls">
        <label class="gm-muted" for="gmCitizen">대국 상대</label>
        <select id="gmCitizen"></select>
        <label class="gm-muted" for="gmLevel">난이도</label>
        <select id="gmLevel">
          <option value="beginner">초급 · 기본 전략</option>
          <option value="intermediate">중급 · 전술 대응</option>
          <option value="advanced" selected>상급 · Rapfi 강화 엔진</option>
        </select>
      </div>
      <p class="gm-muted" id="gmCitizenBio"></p>
      <div class="gm-actions">
        <button class="gm-primary" id="gmStart">대국 시작</button>
        <button class="gm-secondary" id="gmShowRules">렌주룰 다시 보기</button>
      </div>
    </div>

    <div class="gm-layout gm-hidden" id="gmGame">
      <div class="panel">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
          <b id="gmOpponentName" style="font-size:14px">시민과 대국</b>
          <span class="gm-pill" id="gmTurnLabel">내 차례 · 흑돌</span>
        </div>
        <div class="gm-status" id="gmStatus">흑돌을 놓아 대국을 시작하세요.</div>
        <div class="gm-board-wrap"><canvas id="gmCanvas" width="720" height="720" aria-label="15줄 렌주 오목판"></canvas></div>
        <div class="gm-controls">
          <button class="gm-secondary" id="gmNew">새 대국</button>
          <button class="gm-secondary" id="gmUndo">한 수 무르기</button>
          <button class="gm-secondary" id="gmRulesDuring">규칙 보기</button>
        </div>
        <p class="gm-muted">흑돌은 정확히 5개를 연결해야 승리합니다. 흑의 금수 위치에는 돌을 놓을 수 없습니다.</p>
      </div>

      <div style="display:flex;flex-direction:column;gap:13px">
        <div class="panel gm-chat">
          <b style="font-size:13px">대국 중 대화</b>
          <div class="gm-chat-log" id="gmChatLog">
            <div class="gm-msg"><b>TOWN</b>대국을 시작하면 시민이 먼저 인사할 거예요.</div>
          </div>
          <div id="gmModerationNotice" class="gm-moderation-notice" role="alert" hidden></div>
          <form class="gm-chat-form" id="gmChatForm">
            <input id="gmChatInput" maxlength="500" placeholder="수를 두면서 시민에게 말 걸기…" autocomplete="off">
            <button class="gm-primary" id="gmChatSend">전송</button>
          </form>
        </div>

        <div class="panel">
          <b style="font-size:13px">대국 정보</b>
          <div class="gm-status" id="gmInfo">내가 흑돌 · 시민이 백돌</div>
          <div class="gm-muted">초급과 중급은 자체 전략 AI를 사용하고, 상급은 Rapfi 전문 렌주 엔진을 사용합니다. 시민의 성격과 대화 기능은 유지됩니다.</div>
        </div>
      </div>
    </div>
  `;

  const main = document.querySelector("main");
  const footer = main && main.querySelector(".footer");

  if (main) main.insertBefore(page, footer || null);

  nav.addEventListener("click", () => {
    if (typeof window.showPage === "function") {
      window.showPage("gomokuPage");
    }

    document.querySelectorAll(".page").forEach(p =>
      p.classList.toggle("active", p === page)
    );

    document.querySelectorAll(".nav[data-page]").forEach(n =>
      n.classList.toggle("active", n === nav)
    );
  });

  function setStatus(text) {
    byId("gmStatus").textContent = text;
  }

  function lineCells(r, c, dr, dc, color) {
    let count = 1;

    for (const sign of [-1, 1]) {
      let rr = r + dr * sign;
      let cc = c + dc * sign;

      while (
        rr >= 0 && rr < SIZE &&
        cc >= 0 && cc < SIZE &&
        state.board[rr][cc] === color
      ) {
        count++;
        rr += dr * sign;
        cc += dc * sign;
      }
    }

    return count;
  }

  const DIRS = [[1,0],[0,1],[1,1],[1,-1]];

  function isOverline(r,c) {
    return DIRS.some(([dr,dc]) =>
      lineCells(r,c,dr,dc,BLACK) >= 6
    );
  }

  function winningPointsForDirection(r,c,dr,dc,color) {
    const wins = [];

    for (let k = -5; k <= 5; k++) {
      if (k === 0) continue;

      const rr = r + dr*k;
      const cc = c + dc*k;

      if (
        rr < 0 || rr >= SIZE ||
        cc < 0 || cc >= SIZE ||
        state.board[rr][cc] !== EMPTY
      ) continue;

      state.board[rr][cc] = color;
      const n = lineCells(rr,cc,dr,dc,color);
      state.board[rr][cc] = EMPTY;

      if (color === BLACK ? n === 5 : n >= 5) {
        wins.push([rr,cc]);
      }
    }

    return wins;
  }

  function openThreeDirections(r,c) {
    let count = 0;

    for (const [dr,dc] of DIRS) {
      let createsOpenFour = false;

      for (let k = -4; k <= 4 && !createsOpenFour; k++) {
        if (k === 0) continue;

        const rr = r + dr*k;
        const cc = c + dc*k;

        if (
          rr < 0 || rr >= SIZE ||
          cc < 0 || cc >= SIZE ||
          state.board[rr][cc] !== EMPTY
        ) continue;

        state.board[rr][cc] = BLACK;
        const wins = winningPointsForDirection(rr,cc,dr,dc,BLACK);
        state.board[rr][cc] = EMPTY;

        if (wins.length >= 2) createsOpenFour = true;
      }

      if (createsOpenFour) count++;
    }

    return count;
  }

  function forbiddenAt(r,c) {
    if (state.board[r][c] !== EMPTY) {
      return "이미 돌이 놓인 자리입니다.";
    }

    state.board[r][c] = BLACK;

    if (isOverline(r,c)) {
      state.board[r][c] = EMPTY;
      return "장목 금수입니다. 흑돌은 6개 이상을 연결할 수 없습니다.";
    }

    if (DIRS.some(([dr,dc]) =>
      lineCells(r,c,dr,dc,BLACK) === 5
    )) {
      state.board[r][c] = EMPTY;
      return "";
    }

    const fours = DIRS.filter(([dr,dc]) =>
      winningPointsForDirection(r,c,dr,dc,BLACK).length > 0
    ).length;

    if (fours >= 2) {
      state.board[r][c] = EMPTY;
      return "44 금수입니다. 한 수로 두 방향의 사를 만들 수 없습니다.";
    }

    const threes = openThreeDirections(r,c);
    state.board[r][c] = EMPTY;

    if (threes >= 2) {
      return "33 금수입니다. 한 수로 두 방향의 열린 삼을 만들 수 없습니다.";
    }

    return "";
  }

  function hasWon(r,c,color) {
    const lengths = DIRS.map(([dr,dc]) =>
      lineCells(r,c,dr,dc,color)
    );

    return color === BLACK
      ? lengths.some(n => n === 5)
      : lengths.some(n => n >= 5);
  }

  function drawBoard() {
    const canvas = byId("gmCanvas");
    const ctx = canvas.getContext("2d");
    const w = canvas.width;
    const pad = 34;
    const step = (w - pad*2)/(SIZE-1);

    ctx.clearRect(0,0,w,w);
    ctx.fillStyle = "#ead7b3";
    ctx.fillRect(0,0,w,w);
    ctx.strokeStyle = "#8f7958";
    ctx.lineWidth = 1.35;

    for (let i=0; i<SIZE; i++) {
      const p = pad+i*step;

      ctx.beginPath();
      ctx.moveTo(pad,p);
      ctx.lineTo(w-pad,p);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(p,pad);
      ctx.lineTo(p,w-pad);
      ctx.stroke();
    }

    [3,7,11].forEach(rr =>
      [3,7,11].forEach(cc => {
        ctx.beginPath();
        ctx.arc(pad+cc*step,pad+rr*step,3.2,0,Math.PI*2);
        ctx.fillStyle = "#705c40";
        ctx.fill();
      })
    );

    for (let r=0; r<SIZE; r++) {
      for (let c=0; c<SIZE; c++) {
        const v = state.board[r][c];
        if (!v) continue;

        const x = pad+c*step;
        const y = pad+r*step;

        ctx.beginPath();
        ctx.arc(x+1,y+2,step*.43,0,Math.PI*2);
        ctx.fillStyle = "#0002";
        ctx.fill();

        ctx.beginPath();
        ctx.arc(x,y,step*.43,0,Math.PI*2);

        const g = ctx.createRadialGradient(
          x-step*.15,y-step*.18,step*.04,
          x,y,step*.45
        );

        if (v === BLACK) {
          g.addColorStop(0,"#666");
          g.addColorStop(.45,"#25282b");
          g.addColorStop(1,"#090a0b");
        } else {
          g.addColorStop(0,"#fff");
          g.addColorStop(.7,"#f4f4f0");
          g.addColorStop(1,"#c8c8c4");
        }

        ctx.fillStyle = g;
        ctx.fill();

        if (
          state.lastMove &&
          state.lastMove[0] === r &&
          state.lastMove[1] === c
        ) {
          ctx.strokeStyle = "#d94e57";
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }
    }
  }

  function canvasPoint(event) {
    const rect = byId("gmCanvas").getBoundingClientRect();
    const scale = byId("gmCanvas").width/rect.width;
    const x = (event.clientX-rect.left)*scale;
    const y = (event.clientY-rect.top)*scale;
    const pad = 34;
    const step = (720-pad*2)/(SIZE-1);

    return [
      Math.round((y-pad)/step),
      Math.round((x-pad)/step)
    ];
  }

  function putStone(r,c,color) {
    state.board[r][c] = color;
    state.moveCount++;
    state.lastMove = [r,c];
    state.history.push({r,c,color});
    drawBoard();
  }

  function setTurn(turn) {
    state.turn = turn;

    byId("gmTurnLabel").textContent =
      state.over
        ? "대국 종료"
        : turn === BLACK
          ? "내 차례 · 흑돌"
          : "시민 차례 · 백돌";
  }

  function addGameMessage(name,text,me=false,moderated=false) {
    const box = byId("gmChatLog");
    const el = document.createElement("div");

    el.className = "gm-msg" + (me ? " me" : "") + (moderated ? " moderated-blind" : "");

    const b = document.createElement("b");
    b.textContent = name;

    const span = document.createElement("span");
    span.textContent = text;

    el.append(b,span);
    box.appendChild(el);
    box.scrollTop = box.scrollHeight;
    return el;
  }

  function getCitizen() {
    return state.citizen ||
      townCitizens.find(c => c.name === byId("gmCitizen").value) ||
      townCitizens[0] ||
      {
        name:"시민",
        job:"시민",
        personality:"차분함",
        bio:""
      };
  }

  function resetGame() {
    state.board = Array.from(
      {length:SIZE},
      () => Array(SIZE).fill(EMPTY)
    );

    state.turn = BLACK;
    state.over = false;
    state.busy = false;
    state.moveCount = 0;
    state.history = [];
    state.chatHistory = [];
    state.lastMove = null;

    byId("gmChatLog").innerHTML = "";
    byId("gmChatInput").value = "";

    setTurn(BLACK);
    setStatus("대국 시작! 흑돌인 당신부터 두세요.");

    byId("gmInfo").textContent =
      `${getCitizen().name} · ${byId("gmLevel").selectedOptions[0].text} · 내가 흑돌 / 시민이 백돌`;

    drawBoard();
    citizenTalk("opening","대국 시작 인사").catch(()=>{});
  }

  function scoreRun(count, openEnds, color) {
    if (count >= 5) return 10000000;
    if (count === 4 && openEnds === 2) return 180000;
    if (count === 4 && openEnds === 1) return 30000;
    if (count === 3 && openEnds === 2) return 7000;
    if (count === 3 && openEnds === 1) return 900;
    if (count === 2 && openEnds === 2) return 350;
    if (count === 2 && openEnds === 1) return 60;
    return 5;
  }

  function evaluatePoint(r,c,color) {
    let total = 0;

    for (const [dr,dc] of DIRS) {
      let count = 1;
      let open = 0;

      for (const sign of [-1,1]) {
        let rr = r+dr*sign;
        let cc = c+dc*sign;

        while (
          rr >= 0 && rr < SIZE &&
          cc >= 0 && cc < SIZE &&
          state.board[rr][cc] === color
        ) {
          count++;
          rr += dr*sign;
          cc += dc*sign;
        }

        if (
          rr >= 0 && rr < SIZE &&
          cc >= 0 && cc < SIZE &&
          state.board[rr][cc] === EMPTY
        ) {
          open++;
        }
      }

      total += scoreRun(count,open,color);
    }

    return total;
  }

  function candidateMoves(color) {
    const found = [];
    let any = false;

    for (let r=0; r<SIZE; r++) {
      for (let c=0; c<SIZE; c++) {
        if (state.board[r][c] !== EMPTY) any = true;
      }
    }

    if (!any) return [[7,7,0]];

    for (let r=0; r<SIZE; r++) {
      for (let c=0; c<SIZE; c++) {
        if (state.board[r][c] !== EMPTY) continue;

        let near = false;

        for (let dr=-2; dr<=2 && !near; dr++) {
          for (let dc=-2; dc<=2; dc++) {
            const rr = r+dr;
            const cc = c+dc;

            if (
              rr >= 0 && rr < SIZE &&
              cc >= 0 && cc < SIZE &&
              state.board[rr][cc] !== EMPTY
            ) {
              near = true;
              break;
            }
          }
        }

        if (!near) continue;
        if (color === BLACK && forbiddenAt(r,c)) continue;

        const own = evaluatePoint(r,c,color);
        const opp = evaluatePoint(r,c,color === BLACK ? WHITE : BLACK);

        found.push([r,c,own*1.08+opp]);
      }
    }

    return found;
  }

  // 모든 즉시 승리 위치를 찾는다.
  function findImmediateWins(color) {
    const wins = [];

    for (let r=0; r<SIZE; r++) {
      for (let c=0; c<SIZE; c++) {
        if (state.board[r][c] !== EMPTY) continue;

        if (color === BLACK && forbiddenAt(r,c)) continue;

        state.board[r][c] = color;
        const win = hasWon(r,c,color);
        state.board[r][c] = EMPTY;

        if (win) wins.push([r,c]);
      }
    }

    return wins;
  }

  function findImmediateWin(color) {
    return findImmediateWins(color)[0] || null;
  }

  // 상대의 단일 즉시 승리 지점을 막는다.
  function findImmediateBlock(color) {
    const opponent = color === WHITE ? BLACK : WHITE;
    const threats = findImmediateWins(opponent);

    if (threats.length !== 1) return null;

    return threats[0];
  }

  // 후보 수를 둔 뒤 상대에게 즉시 승리를 허용하는지 검사한다.
  function countImmediateThreatsAfterMove(r,c,color) {
    state.board[r][c] = color;

    const opponent = color === WHITE ? BLACK : WHITE;
    const threats = findImmediateWins(opponent);

    state.board[r][c] = EMPTY;

    return threats.length;
  }

  // 상대의 열린 3목 위협을 평가한다.
  function countOpenThreeThreats(color) {
    let count = 0;

    for (let r=0; r<SIZE; r++) {
      for (let c=0; c<SIZE; c++) {
        if (state.board[r][c] !== EMPTY) continue;
        if (color === BLACK && forbiddenAt(r,c)) continue;

        state.board[r][c] = color;

        let createsFour = false;

        for (const [dr,dc] of DIRS) {
          const wins = winningPointsForDirection(
            r,c,dr,dc,color
          );

          if (wins.length >= 2) {
            createsFour = true;
            break;
          }
        }

        state.board[r][c] = EMPTY;

        if (createsFour) count++;
      }
    }

    return count;
  }

  function chooseAIMove() {
    const candidates = candidateMoves(WHITE);

    if (!candidates.length) return null;

    candidates.sort((a,b) => b[2]-a[2]);

    // 1. 자기 즉시 승리는 무조건 선택한다.
    const win = findImmediateWin(WHITE);

    if (win) {
      return [win[0],win[1],0];
    }

    // 2. 상대가 한 곳에서 즉시 이길 수 있으면 반드시 막는다.
    const blackWins = findImmediateWins(BLACK);

    if (blackWins.length === 1) {
      const [r,c] = blackWins[0];

      return [r,c,0];
    }

    // 3. 후보 수를 실제로 시험해 안전성을 평가한다.
    const evaluated = [];

    for (const move of candidates) {
      const [r,c,baseScore] = move;

      // 백돌을 임시로 놓는다.
      state.board[r][c] = WHITE;

      // 백돌을 놓은 뒤 흑이 즉시 이길 수 있는지 확인한다.
      const immediateThreats = findImmediateWins(BLACK);

      // 흑의 열린 3목 위협을 계산한다.
      const openThreeThreats = countOpenThreeThreats(BLACK);

      // 백의 공격 형태도 평가한다.
      const ownAttack = evaluatePoint(r,c,WHITE);

      state.board[r][c] = EMPTY;

      let score = baseScore + ownAttack * 0.25;

      // 즉시 패배를 허용하는 후보는 매우 큰 감점.
      score -= immediateThreats.length * 1000000;

      // 상대의 열린 3목 위협을 방치하는 후보도 감점.
      score -= openThreeThreats * 2500;

      evaluated.push({
        move,
        score,
        immediateThreats: immediateThreats.length
      });
    }

    // 즉시 패배를 허용하지 않는 후보를 우선한다.
    let safeMoves = evaluated.filter(
      item => item.immediateThreats === 0
    );

    // 안전한 수가 하나도 없다면 피해가 가장 적은 수를 찾는다.
    if (!safeMoves.length) {
      safeMoves = evaluated;
    }

    safeMoves.sort((a,b) => b.score-a.score);

    // 4. 중급은 상위 두 후보 안에서 선택한다.
    if (state.level === "intermediate") {
      const pool = safeMoves.slice(
        0,
        Math.min(2,safeMoves.length)
      );

      return pool[
        Math.floor(Math.random()*pool.length)
      ].move;
    }

    // 5. 초급은 기본기를 유지하면서 상위 네 후보 중 선택한다.
    // 복잡한 장기 전략에서는 중급보다 실수할 가능성이 높다.
    const pool = safeMoves.slice(
      0,
      Math.min(4,safeMoves.length)
    );

    return pool[
      Math.floor(Math.random()*pool.length)
    ].move;
  }

  async function citizenTalk(kind,message) {
    const c = getCitizen();

    const context = {
      kind,
      message: message || "",
      moveCount: state.moveCount,
      level: state.level,
      levelLabel: ({
        beginner:"초급",
        intermediate:"중급",
        advanced:"상급"
      })[state.level],

      board: state.board
        .map(row => row.map(v =>
          v === BLACK ? "B" : v === WHITE ? "W" : "."
        ).join(""))
        .join("\n"),

      recentMoves: state.history.slice(-8).map(m =>
        `${m.color===BLACK?"흑":"백"}(${m.r+1},${m.c+1})`
      ),

      recentDialogue: state.chatHistory.slice(-8)
    };

    const response = await fetch("/api/gomoku-chat", {
      method: "POST",
      headers: {"Content-Type":"application/json"},
      body: JSON.stringify({
        visitorId: getVisitorId(),
        citizen: {
          name:c.name,
          job:c.job,
          age:c.age,
          personality:c.personality,
          bio:c.bio,
          likes:c.likes
        },
        context
      })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "시민 대화 오류");
    }

    if (data.moderated) {
      if (data.source === "visitor") return { moderated: true, source: "visitor", violation: data.violation, violationCount: data.violationCount, blockedUntil: data.blockedUntil, error: data.error };
      addGameMessage(c.name,"이 메시지는 커뮤니티 가이드라인에 따라 블라인드 처리되었습니다.",false,true);
      return { moderated: true, source: "citizen" };
    }

    if (data.reply) {
      addGameMessage(c.name,data.reply);
      state.chatHistory.push({
        name:c.name,
        text:data.reply
      });
    }
  }

  /* Rapfi Worker management */
  let engineWorker = null;
  let engineReady = false;
  let engineRequestId = 0;
  const engineWaiters = new Map();
  let engineWorkerPromise = null;

  function rejectAllEngineWaiters(error) {
    for (const waiter of engineWaiters.values()) {
      waiter.reject(error);
    }
    engineWaiters.clear();
  }

  function describeWorkerError(event) {
    const parts = [];

    if (event && event.message) {
      parts.push("메시지: " + event.message);
    }

    if (event && event.filename) {
      parts.push("파일: " + event.filename);
    }

    if (event && event.lineno) {
      parts.push("줄: " + event.lineno);
    }

    if (event && event.colno) {
      parts.push("열: " + event.colno);
    }

    if (event && event.error && event.error.message) {
      parts.push("상세: " + event.error.message);
    }

    return parts.length
      ? parts.join("\n")
      : "브라우저가 Worker 종료 원인을 전달하지 않았습니다.";
  }

  function handleWorkerFailure(message) {
    const error = new Error(message);

    engineReady = false;

    if (engineWorker) {
      try {
        engineWorker.terminate();
      } catch (_) {}
    }

    engineWorker = null;
    engineWorkerPromise = null;

    rejectAllEngineWaiters(error);

    setStatus(
      "Rapfi Worker 실행 오류\n" +
      message +
      "\n\n오류 내용을 그대로 전달해 주세요."
    );

    console.error("Rapfi Worker failure:", error);
  }

  function ensureEngineWorker() {
    if (engineWorker) return Promise.resolve();
    if (engineWorkerPromise) return engineWorkerPromise;

    engineWorkerPromise = (async () => {
      if (typeof Worker === "undefined") {
        throw new Error(
          "이 브라우저에서는 오목 AI 엔진을 실행할 수 없습니다."
        );
      }

      // Registration starts when this module loads. Wait briefly for control so
      // the dedicated engine Worker inherits the cache-enabled controller.
      // The wait is bounded to preserve the existing engine-start fallback.
      await engineServiceWorkerReady;

      if (engineWorker) return;

      engineWorker = new Worker("./gomoku-engine-worker.js?v=rapfi-cache-diagnostics-20261211");

      engineWorker.onmessage = event => {
        const data = event.data || {};

        if (data.type === "ready") {
          engineReady = true;
          setStatus("Rapfi 렌주 엔진 준비 완료 (" + (data.build || "버전 미확인") + "). 대국을 진행합니다.");
          return;
        }

        if (data.type === "error") {
          const waiter = engineWaiters.get(data.requestId);

          if (waiter) {
            engineWaiters.delete(data.requestId);
            waiter.reject(
              new Error(data.message || "Rapfi 엔진 오류")
            );
          } else {
            setStatus(
              "Rapfi 엔진 초기화 오류\\n" +
              (data.message || "상세 오류가 전달되지 않았습니다.")
            );
          }

          return;
        }

        if (data.type === "move") {
          const waiter = engineWaiters.get(data.requestId);

          if (waiter) {
            engineWaiters.delete(data.requestId);
            waiter.resolve([data.y,data.x]);
          }

          return;
        }

        if (data.type === "log") {
          console.debug("Rapfi:",data.message);
        }
      };

      engineWorker.onerror = event => {
        if (event && typeof event.preventDefault === "function") {
          event.preventDefault();
        }

        handleWorkerFailure(
          "Worker에서 오류 이벤트가 발생했습니다.\\n" +
          describeWorkerError(event)
        );
      };

      engineWorker.onmessageerror = event => {
        handleWorkerFailure(
          "Worker 메시지를 해석하지 못했습니다.\\n" +
          describeWorkerError(event)
        );
      };

      try {
        engineWorker.postMessage({type:"init"});
      } catch (error) {
        handleWorkerFailure(
          "Worker 초기화 메시지 전송 실패: " +
          (error.message || String(error))
        );
        throw error;
      }
    })().catch(error => {
      engineWorkerPromise = null;
      throw error;
    });

    return engineWorkerPromise;
  }

  async function askRapfiForMove() {
    await ensureEngineWorker();

    const requestId = ++engineRequestId;

    const timeoutByLevel = {
      beginner:1200,
      intermediate:4200,
      advanced:9000
    };

    const moves = state.history.map(move => ({
      x:move.c,
      y:move.r,
      player:move.color === BLACK ? 1 : 2
    }));

    return new Promise((resolve,reject) => {
      engineWaiters.set(requestId,{resolve,reject});

      try {
        engineWorker.postMessage({
          type:"move",
          requestId,
          timeout:timeoutByLevel[state.level] || 4200,
          moves
        });
      } catch (error) {
        engineWaiters.delete(requestId);
        reject(error);
      }
    });
  }

  async function makeAIMove() {
    if (state.over || state.busy) return;

    state.busy = true;
    setTurn(WHITE);

    const useRapfi = state.level === "advanced";

    setStatus(
      useRapfi
        ? `${getCitizen().name}이(가) 강화 렌주 엔진으로 계산하고 있습니다…`
        : `${getCitizen().name}이(가) 다음 수를 생각하고 있습니다…`
    );

    try {
      let move;

      if (useRapfi) {
        // 상급은 Rapfi 엔진만 사용한다. 엔진 실패 시 하위 AI로
        // 자동 강등하지 않고 오류를 표시해 실제 난이도를 보장한다.
        move = await askRapfiForMove();
      } else {
        const candidate = chooseAIMove();

        move = candidate
          ? [candidate[0],candidate[1]]
          : null;
      }

      if (!move || !Array.isArray(move)) {
        throw new Error("AI가 유효한 수를 찾지 못했습니다.");
      }

      const [r,c] = move;

      if (
        r < 0 || r >= SIZE ||
        c < 0 || c >= SIZE ||
        state.board[r][c] !== EMPTY
      ) {
        throw new Error(
          "AI가 이미 돌이 놓인 위치를 선택했습니다."
        );
      }

      putStone(r,c,WHITE);
      state.busy = false;

      if (hasWon(r,c,WHITE)) {
        state.over = true;
        setStatus(
          `${getCitizen().name} 승리! 백돌이 5개 이상 연결했습니다.`
        );
        setTurn(WHITE);

      } else if (state.moveCount >= SIZE*SIZE) {
        state.over = true;
        setStatus("무승부입니다.");
        setTurn(WHITE);

      } else {
        setTurn(BLACK);
        setStatus("시민이 수를 두었습니다. 이제 당신 차례입니다.");
      }

      try {
        await citizenTalk(
          "move",
          "방금 둔 수에 대해 짧게 반응해 주세요. 성격과 현재 대국 흐름에 맞춰 자연스럽게 말해 주세요."
        );
      } catch (err) {
        console.warn("대국 대사 생성 실패:",err);
      }

    } catch (err) {
      state.busy = false;
      setTurn(BLACK);

      setStatus(
        "AI 계산 오류\n" +
        (err.message || "알 수 없는 오류") +
        "\n\n브라우저 콘솔에도 상세 오류를 기록했습니다."
      );

      console.error("Gomoku AI error:",err);
    }
  }

  function playerMove(r,c) {
    if (state.over || state.busy || state.turn !== BLACK) return;
    if (r < 0 || r >= SIZE || c < 0 || c >= SIZE) return;
    if (state.board[r][c] !== EMPTY) return;

    const ban = forbiddenAt(r,c);

    if (ban) {
      setStatus(ban);
      return;
    }

    putStone(r,c,BLACK);

    if (hasWon(r,c,BLACK)) {
      state.over = true;
      setStatus("축하합니다! 흑돌이 정확히 5개를 연결해 승리했습니다.");
      setTurn(BLACK);
      return;
    }

    if (state.moveCount >= SIZE*SIZE) {
      state.over = true;
      setStatus("무승부입니다.");
      setTurn(BLACK);
      return;
    }

    setTurn(WHITE);
    makeAIMove();
  }

  function startGame() {
    const name = byId("gmCitizen").value;

    state.citizen =
      townCitizens.find(c => c.name === name) ||
      townCitizens[0] ||
      null;

    state.level = byId("gmLevel").value;

    byId("gmSetup").classList.add("gm-hidden");
    byId("gmGame").classList.remove("gm-hidden");

    resetGame();
  }

  const select = byId("gmCitizen");

  if (townCitizens.length) {
    select.innerHTML = townCitizens.map(c =>
      `<option value="${escapeHTML(c.name)}">${escapeHTML(c.name)} · ${escapeHTML(c.job)}</option>`
    ).join("");

    const preferred =
      townCitizens.find(c => c.name === "도윤") ||
      townCitizens[0];

    select.value = preferred.name;
    state.citizen = preferred;

    byId("gmCitizenBio").textContent =
      `${preferred.name} · ${preferred.age}세 · ${preferred.job} — ${preferred.personality}`;

  } else {
    select.innerHTML =
      '<option value="">시민 정보를 불러오지 못했습니다</option>';
  }

  select.addEventListener("change",() => {
    state.citizen =
      townCitizens.find(c => c.name === select.value) || null;

    const c = state.citizen;

    byId("gmCitizenBio").textContent = c
      ? `${c.name} · ${c.age}세 · ${c.job} — ${c.personality}`
      : "";
  });

  byId("gmContinue").addEventListener("click",() => {
    byId("gmIntro").classList.add("gm-hidden");
    byId("gmSetup").classList.remove("gm-hidden");
  });

  byId("gmShowRules").addEventListener("click",() => {
    byId("gmSetup").classList.add("gm-hidden");
    byId("gmIntro").classList.remove("gm-hidden");
  });

  byId("gmRulesDuring").addEventListener("click",() => {
    byId("gmGame").classList.add("gm-hidden");
    byId("gmIntro").classList.remove("gm-hidden");
  });

  byId("gmStart").addEventListener("click",async () => {
    const button = byId("gmStart");
    const level = byId("gmLevel").value;

    if (level === "advanced") {
      button.disabled = true;
      button.textContent = "Rapfi 상급 엔진 준비 중…";
      byId("gmCitizenBio").textContent = "상급 Rapfi 엔진과 모델 파일을 확인하고 있습니다.";

      try {
        await ensureEngineWorker();
      } catch (err) {
        byId("gmCitizenBio").textContent =
          "상급 엔진 초기화 실패: " + (err.message || "알 수 없는 오류") +
          " · 하급 AI로 대체하지 않았습니다.";
        button.disabled = false;
        button.textContent = "대국 시작";
        return;
      }
    }

    startGame();

    if (level === "advanced") {
      setStatus("Rapfi 상급 렌주 엔진 준비 완료. 상급 엔진으로 대국합니다.");
      button.disabled = false;
      button.textContent = "대국 시작";
    }
  });

  byId("gmNew").addEventListener("click",resetGame);

  byId("gmUndo").addEventListener("click",() => {
    if (
      state.busy ||
      state.over ||
      state.history.length < 2
    ) {
      setStatus(
        "무르기는 시민의 응수까지 진행된 뒤 사용할 수 있습니다."
      );
      return;
    }

    for (let i=0; i<2; i++) {
      const m = state.history.pop();
      if (m) state.board[m.r][m.c] = EMPTY;
    }

    state.moveCount = state.history.length;

    state.lastMove = state.history.length
      ? [
          state.history[state.history.length-1].r,
          state.history[state.history.length-1].c
        ]
      : null;

    state.turn = BLACK;
    drawBoard();
    setTurn(BLACK);
    setStatus("직전의 한 수씩 되돌렸습니다. 다시 두세요.");
  });

  byId("gmCanvas").addEventListener("click",event => {
    const [r,c] = canvasPoint(event);
    playerMove(r,c);
  });

  byId("gmChatForm").addEventListener("submit",async event => {
    event.preventDefault();

    const input = byId("gmChatInput");
    const message = input.value.trim();

    if (!message) return;

    const notice = byId("gmModerationNotice");
    const currentModeration = getSharedModerationState();
    if (currentModeration.blockedUntil > Date.now()) {
      showGomokuModerationLock(currentModeration.blockedUntil,input,notice);
      return;
    }
    input.value = "";
    const visitorBubble = addGameMessage("나",message,true);
    visitorBubble.style.visibility = "hidden";
    byId("gmChatSend").disabled = true;
    input.disabled = true;

    try {
      const moderation = await citizenTalk("chat",message);
      if (moderation?.source === "visitor") {
        visitorBubble.style.visibility = "visible";
        visitorBubble.classList.add("moderated-blind");
        const text = visitorBubble.querySelector("span");
        if (text) text.textContent = "이 메시지는 커뮤니티 가이드라인에 따라 블라인드 처리되었습니다.";
        const previous = getSharedModerationState();
        const serverCount = Number(moderation.violationCount) || 0;
        let count = moderation.blockedUntil
          ? Math.max(previous.count, serverCount)
          : Math.max(previous.count + 1, serverCount);
        let until = moderation.blockedUntil ? new Date(moderation.blockedUntil).getTime() : 0;
        if (!until && count >= 3) until = Date.now() + 60000;
        const nextState = {count,blockedUntil:until};
        saveSharedModerationState(nextState);
        notice.classList.remove("hidden");
        notice.hidden = false;
        if (until > Date.now()) {
          notice.dataset.blockedUntil = String(until);
          showGomokuModerationLock(until,input,notice);
        } else {
          notice.textContent = "경고 " + count + "/3회: 부적절한 표현은 사용할 수 없습니다. 3회 위반 시 1분간 채팅이 제한됩니다.";
          input.disabled = false;
          byId("gmChatSend").disabled = false;
        }
      } else {
        visitorBubble.style.visibility = "visible";
        state.chatHistory.push({ name:"방문자", text:message });
        input.disabled = false;
        byId("gmChatSend").disabled = false;
      }
    } catch (err) {
      visitorBubble.remove();
      addGameMessage("TOWN CENTRAL AI","대화 연결에 실패했습니다. 잠시 후 다시 시도해 주세요.");
      input.disabled = false;
      byId("gmChatSend").disabled = false;
    } finally {
      input.focus();
    }
  });

  drawBoard();
})();
