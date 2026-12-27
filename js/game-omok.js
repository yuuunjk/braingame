/* ⑩ 오목 — 고전 나무 바둑판, AI 쉬움/보통/어려움 + 2인용
   v1.1: AI 대결 시 내 말(흑/백)을 고르고 시작 · 전통 규칙대로 흑 선공(내가 백이면 AI가 먼저)
   v1.2: 난이도 차이를 분명히 — 쉬움은 돌 근처·변두리 금지 + 3목/4목 방어에 적당한 빈틈(아이도 이길 수 있게),
   보통은 대부분 방어하되 가끔 빈틈, 어려움은 열린 4목·4목을 모두 막고 2수 앞까지 읽는다
   v1.3(2026-12-26): AI 쉬움 완화(초반엔 서둘러 끝내지 않고 방어율↓) · 판 크기 11×11(넓은 칸, 쉬움 기본)/15×15(보통·어려움·2인용 기본) + 판 크기 직접 선택
   v1.4(2026-12-27): 🎯 연습모드를 걷어내고 AI 쉬움·보통·어려움 + 2인용 4개 모드만 — 판 크기 선택과 AI 쉬움 완화는 유지 */
(function () {
  'use strict';
  var BP = window.BP;
  var VB = 450;
  var DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];

  // 패턴 점수
  var S_WIN = 10000000, S_OPEN4 = 1000000, S_FOUR = 100000, S_OPEN3 = 20000, S_THREE = 2000;
  var S_OPEN2 = 800, S_TWO = 150, S_OPEN1 = 20, S_ONE = 4;

  // 판 크기 — easy 기본 11×11(칸 넓고 돌 큼직), normal·hard·2p 기본 15×15
  var BOARDS = {
    small: { key: 'small', label: '11×11 넓은 칸', N: 11, MARGIN: 25, PITCH: 40, R: 17.5, LAST_R: 6.5, WIN_R: 19.6, HIT: 32, STARS: [[2, 2], [2, 8], [8, 2], [8, 8], [5, 5]] },
    big: { key: 'big', label: '15×15 기본', N: 15, MARGIN: 15, PITCH: 30, R: 13.2, LAST_R: 5, WIN_R: 14.5, HIT: 24, STARS: [[3, 3], [3, 11], [11, 3], [11, 11], [7, 7]] }
  };
  function defaultBoardFor(mode) { return mode === 'easy' ? 'small' : 'big'; }

  /* ---------- 보드/AI 공통 (보드 크기 b.length 를 동적으로 사용) ---------- */
  function inB(n, r, c) { return r >= 0 && r < n && c >= 0 && c < n; }
  function checkWin(b, r, c, p) {
    var n = b.length;
    for (var d = 0; d < 4; d++) {
      var dr = DIRS[d][0], dc = DIRS[d][1], cnt = 1;
      for (var s = -1; s <= 1; s += 2) {
        var rr = r + dr * s, cc = c + dc * s;
        while (inB(n, rr, cc) && b[rr][cc] === p) { cnt++; rr += dr * s; cc += dc * s; }
      }
      if (cnt >= 5) return true;
    }
    return false;
  }
  // (r,c)에 p를 놓는다고 가정했을 때 4방향의 [연속 개수, 열린 끝 수]
  function linesThrough(b, r, c, p) {
    var n = b.length, res = [];
    for (var d = 0; d < 4; d++) {
      var dr = DIRS[d][0], dc = DIRS[d][1], cnt = 1, open = 0;
      for (var s = -1; s <= 1; s += 2) {
        var rr = r + dr * s, cc = c + dc * s;
        while (inB(n, rr, cc) && b[rr][cc] === p) { cnt++; rr += dr * s; cc += dc * s; }
        if (inB(n, rr, cc) && !b[rr][cc]) open++;
      }
      res.push([cnt, open]);
    }
    return res;
  }
  function scorePoint(b, r, c, p) {
    var total = 0, ls = linesThrough(b, r, c, p);
    for (var i = 0; i < ls.length; i++) {
      var cnt = ls[i][0], open = ls[i][1];
      if (cnt >= 5) return S_WIN;
      if (cnt === 4) total += open === 2 ? S_OPEN4 : (open === 1 ? S_FOUR : 0);
      else if (cnt === 3) total += open === 2 ? S_OPEN3 : (open === 1 ? S_THREE : 0);
      else if (cnt === 2) total += open === 2 ? S_OPEN2 : (open === 1 ? S_TWO : 0);
      else if (cnt === 1) total += open === 2 ? S_OPEN1 : (open === 1 ? S_ONE : 0);
    }
    return total;
  }
  function candidates(b) {
    var n = b.length, out = [], any = false, r, c;
    for (r = 0; r < n && !any; r++) for (c = 0; c < n; c++) if (b[r][c]) { any = true; break; }
    if (!any) { var mid = ((n - 1) / 2) | 0; return [{ r: mid, c: mid }]; }
    for (r = 0; r < n; r++) for (c = 0; c < n; c++) {
      if (b[r][c]) continue;
      var near = false;
      for (var dr = -2; dr <= 2 && !near; dr++) for (var dc = -2; dc <= 2; dc++) {
        if (!inB(n, r + dr, c + dc)) continue;
        if (b[r + dr][c + dc]) { near = true; break; }
      }
      if (near) out.push({ r: r, c: c });
    }
    return out;
  }
  function copyBoard(b) { return b.map(function (row) { return row.slice(); }); }
  function countStones(b) {
    var n = b.length, k = 0;
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (b[r][c]) k++;
    return k;
  }
  function near1(b, r, c) {
    var n = b.length;
    for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      if (inB(n, r + dr, c + dc) && b[r + dr][c + dc]) return true;
    }
    return false;
  }
  function bestBy(list, fn) {
    var best = null, bv = -Infinity;
    for (var i = 0; i < list.length; i++) { var v = fn(list[i]); if (v > bv) { bv = v; best = list[i]; } }
    return best;
  }
  function catScore(s) {
    if (s >= S_WIN) return 7;
    if (s >= S_OPEN4) return 6;
    if (s >= S_FOUR) return 5;
    if (s >= S_OPEN3) return 4;
    if (s >= S_THREE) return 3;
    if (s >= S_TWO) return 2;
    if (s >= S_OPEN1 || s >= S_ONE) return 1;
    return 0;
  }
  function pickOne(x) { return x ? { r: x.r, c: x.c } : null; }

  /* ---------- AI 쉬움: 판이 더 길게 이어지고 아이가 3목·4목·5목을 여러 번 만들어 볼 수 있게 ---------- */
  // - 전체 돌이 16개 이하인 초반엔 AI가 5목·열린 4목으로 서둘러 끝내지 않는다(이기는 수 20% · 열린 4목 15%)
  // - 방어율도 낮춤: 5목 막기 45% · 열린 4목 막기 25% · 4목 막기 20% · 열린 3목 막기 25%
  function easyChoose(b, me, opp, scored, stones) {
    var early = stones <= 16;
    var rWin = early ? 0.20 : 0.75;
    var rOpen4 = early ? 0.15 : 0.60;
    var R_DEF_WIN = 0.45, R_DEF_OPEN4 = 0.25, R_DEF_FOUR = 0.20, R_DEF_OPEN3 = 0.25;

    var pool = scored.filter(function (x) {
      var tactical = x.atk >= S_THREE || x.def >= S_THREE;
      if (tactical) return true;
      if (x.r === 0 || x.r === b.length - 1 || x.c === 0 || x.c === b.length - 1) return false;
      return near1(b, x.r, x.c);
    });
    if (!pool.length) pool = scored.slice();
    function dropHighThreat(list, limit) {
      var alt = list.filter(function (x) { return x.def < limit; });
      return alt.length ? alt : list;
    }
    function pickAtk(list) {
      return pickOne(bestBy(list, function (x) { return x.atk + x.def * 0.3; }));
    }

    // 1) 상대가 바로 이기는 수(5목) → 45%만 막는다
    var defWin = pool.filter(function (x) { return x.def >= S_WIN; });
    if (defWin.length) {
      if (Math.random() < R_DEF_WIN) return pickAtk(defWin);
      pool = dropHighThreat(pool, S_WIN);
    }

    // 2) 내가 바로 이기는 수(atk >= S_WIN) → 초반 20%, 중반 이후 75%
    var myWin = pool.filter(function (x) { return x.atk >= S_WIN; });
    if (myWin.length) {
      if (Math.random() < rWin) return pickAtk(myWin);
      var noWin = pool.filter(function (x) { return x.atk < S_WIN; });
      if (noWin.length) pool = noWin;
    }

    // 3) 내 열린 4목(atk >= S_OPEN4) → 초반 15%, 중반 이후 60%
    var myOpen4 = pool.filter(function (x) { return x.atk >= S_OPEN4 && x.atk < S_WIN; });
    if (myOpen4.length) {
      if (Math.random() < rOpen4) return pickAtk(myOpen4);
      var noO4 = pool.filter(function (x) { return x.atk < S_OPEN4; });
      if (noO4.length) pool = noO4;
    }

    // 4) 상대 열린 4목을 허용하는 자리 → 25%만 막는다
    var defOpen4 = pool.filter(function (x) { return x.def >= S_OPEN4 && x.def < S_WIN; });
    if (defOpen4.length) {
      if (Math.random() < R_DEF_OPEN4) return pickAtk(defOpen4);
      pool = dropHighThreat(pool, S_OPEN4);
    }

    // 5) 상대 4목을 허용하는 자리 → 20%만 막는다
    var defFour = pool.filter(function (x) { return x.def >= S_FOUR && x.def < S_OPEN4; });
    if (defFour.length) {
      if (Math.random() < R_DEF_FOUR) return pickAtk(defFour);
      pool = dropHighThreat(pool, S_FOUR);
    }

    // 6) 상대 열린 3목 → 25%만 막는다
    var defOpen3 = pool.filter(function (x) { return x.def >= S_OPEN3 && x.def < S_FOUR; });
    if (defOpen3.length) {
      if (Math.random() < R_DEF_OPEN3) return pickAtk(defOpen3);
      pool = dropHighThreat(pool, S_OPEN3);
    }

    // 7) 그 외: 공격 위주로 두되 돌 근처 상위 3곳 중 하나를 고른다
    pool.forEach(function (x) { x.total = x.atk + x.def * 0.25; });
    pool.sort(function (a, b2) { return b2.total - a.total; });
    var top = pool.slice(0, Math.min(3, pool.length));
    var r = Math.random();
    var idx = r < 0.55 ? 0 : (r < 0.82 ? Math.min(1, top.length - 1) : Math.min(2, top.length - 1));
    if (idx > 0 && top[idx].total < top[0].total * 0.45) idx = 0;
    return pickOne(top[idx]);
  }

  // 보통: 대부분 막되 가끔 한 수씩 빈틈을 둔다 (어려움보다 한 단계 낮은 수비)
  function normalChoose(scored) {
    var defOpen4 = scored.filter(function (x) { return x.def >= S_OPEN4; });
    if (defOpen4.length) {
      if (Math.random() < 0.9) return pickOne(bestBy(defOpen4, function (x) { return x.atk + x.def * 0.5; }));
      scored = scored.filter(function (x) { return x.def < S_FOUR; });
      if (!scored.length) return pickOne(bestBy(defOpen4, function (x) { return x.atk + x.def * 0.5; }));
    }
    var defFour = scored.filter(function (x) { return x.def >= S_FOUR; });
    if (defFour.length) {
      if (Math.random() < 0.85) return pickOne(bestBy(defFour, function (x) { return x.atk + x.def * 0.5; }));
      scored = scored.filter(function (x) { return x.def < S_OPEN3; });
      if (!scored.length) return pickOne(bestBy(defFour, function (x) { return x.atk + x.def * 0.5; }));
    }
    var defOpen3 = scored.filter(function (x) { return x.def >= S_OPEN3; });
    if (defOpen3.length) {
      if (Math.random() < 0.8) return pickOne(bestBy(defOpen3, function (x) { return x.atk + x.def * 0.5; }));
      var alt = scored.filter(function (x) { return x.def < S_OPEN3; });
      if (alt.length) scored = alt;
    }
    scored.forEach(function (x) { x.total = x.atk + x.def * 1.0; });
    scored.sort(function (a, b2) { return b2.total - a.total; });
    if (scored.length > 1 && scored[1].total >= scored[0].total * 0.9 && Math.random() < 0.2) return pickOne(scored[1]);
    return pickOne(scored[0]);
  }

  function aiChoose(b, me, level) {
    var opp = me === 'X' ? 'O' : 'X';
    var cands = candidates(b);
    if (!cands.length) return null;
    var scored = cands.map(function (q) {
      var atk = scorePoint(b, q.r, q.c, me), def = scorePoint(b, q.r, q.c, opp);
      return { r: q.r, c: q.c, atk: atk, def: def, total: atk + def };
    });

    if (level === 'easy') return easyChoose(b, me, opp, scored, countStones(b));

    // 1) 내가 바로 이기는 수 (보통·어려움 공통)
    var wins = scored.filter(function (x) { return x.atk >= S_WIN; });
    if (wins.length) return pickOne(bestBy(wins, function (x) { return x.atk + x.def; }));

    // 2) 상대가 바로 이기는 수는 반드시 막는다 (보통·어려움)
    var blocks = scored.filter(function (x) { return x.def >= S_WIN; });
    if (blocks.length) return pickOne(bestBy(blocks, function (x) { return x.atk + x.def * 0.5; }));

    // 3) 내가 열린 4목(다음 수에 무조건 승리)을 만드는 수
    var open4 = scored.filter(function (x) { return x.atk >= S_OPEN4; });
    if (open4.length) return pickOne(bestBy(open4, function (x) { return x.atk + x.def; }));

    if (level === 'normal') return normalChoose(scored);

    // 4) 어려움: 상대 위협(열린 4목·4목)을 모두 막고 상위 8개를 2수 앞까지 확인
    var defW = 1.06;
    scored.forEach(function (x) { x.total = x.atk + x.def * defW; });
    scored.sort(function (a, b2) { return b2.total - a.total; });

    var open4Def = scored.filter(function (x) { return x.def >= S_OPEN4; });
    if (open4Def.length) {
      open4Def.sort(function (a, b2) { return (b2.atk + b2.def * defW) - (a.atk + a.def * defW); });
      return pickOne(open4Def[0]);
    }
    var fourDef = scored.filter(function (x) { return x.def >= S_FOUR; });
    if (fourDef.length && scored[0].atk < S_FOUR) {
      fourDef.sort(function (a, b2) { return (b2.atk + b2.def * defW) - (a.atk + a.def * defW); });
      return pickOne(fourDef[0]);
    }

    var tried = scored.slice(0, Math.min(8, scored.length));
    var best = null, bestVal = -Infinity;
    for (var t = 0; t < tried.length; t++) {
      var mv = tried[t];
      var nb = copyBoard(b);
      nb[mv.r][mv.c] = me;
      var oc = candidates(nb);
      var oppBestAtk = 0, oppWin = false;
      for (var k = 0; k < oc.length; k++) {
        var q = oc[k];
        var oa = scorePoint(nb, q.r, q.c, opp);
        if (oa >= S_WIN) { oppWin = true; break; }
        if (oa > oppBestAtk) oppBestAtk = oa;
      }
      if (oppWin) continue; // 상대가 바로 이기는 수를 허용하는 수
      var forcing = mv.atk >= S_FOUR; // 4목 이상을 만들면 상대는 막아야 한다
      var val = mv.atk + mv.def * 1.05 - (forcing ? 0 : oppBestAtk * 0.85);
      if (val > bestVal) { bestVal = val; best = mv; }
    }
    if (best) return pickOne(best);
    return pickOne(tried[0] || scored[0]);
  }

  // 테스트용 (AI·판 크기 설정 검증)
  BP._omokAI = {
    choose: aiChoose, score: scorePoint, candidates: candidates,
    BOARDS: BOARDS, defaultBoardFor: defaultBoardFor,
    S: { WIN: S_WIN, OPEN4: S_OPEN4, FOUR: S_FOUR, OPEN3: S_OPEN3 }
  };

  var STONES_SVG = '<svg class="stones-ic" viewBox="0 0 44 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#1f232c" stroke="#05070a" stroke-width="1.5"/><circle cx="9" cy="8" r="3" fill="#6f7585" opacity=".85"/><circle cx="31" cy="12" r="10" fill="#fff" stroke="#9aa4b8" stroke-width="1.5"/><circle cx="28" cy="8" r="3" fill="#e4e9f2"/></svg>';

  BP.register('omok', {
    emoji: STONES_SVG, title: '오목', theme: '고전 나무 바둑판', bodyClass: 'omok-page', kind: 'board',
    mount: function (stage, api) {
      stage.innerHTML =
        '<section class="ok-wrap"><div class="ok-board">' +
        '  <svg data-role="board" viewBox="0 0 450 450"></svg>' +
        '</div></section>' +
        '<aside class="panel">' +
        '  <div class="p-card"><div class="p-title">🪵 다섯 알을 먼저!</div>' +
        '    <div class="turn-box" style="margin-top:8px"><span class="stone-ic black" data-role="turnIc"></span>' +
        '    <div class="turn-txt"><b data-role="turnTxt">내 차례</b><span data-role="turnSub">흑 · 나(사람)</span></div></div>' +
        '    <div style="margin-top:10px"><span class="turn-pill" data-bp-think>🕰 제한 없음</span></div></div>' +
        '  <div class="p-card" data-role="sideCard"><div class="p-label">내 말 (AI 대결)</div>' +
        '    <div class="seg side-seg" data-role="sideSeg">' +
        '      <button type="button" class="seg-btn" data-side="X">⚫ 흑 <small>먼저</small></button>' +
        '      <button type="button" class="seg-btn" data-side="O">⚪ 백 <small>AI 먼저</small></button>' +
        '    </div><div class="tiny-note" data-role="sideNote"></div></div>' +
        '  <div class="p-card" data-role="sizeCard"><div class="p-label">판 크기</div>' +
        '    <div class="seg size-seg" data-role="sizeSeg" role="group" aria-label="판 크기">' +
        '      <button type="button" class="seg-btn" data-size="small">11×11 넓은 칸</button>' +
        '      <button type="button" class="seg-btn" data-size="big">15×15 기본</button>' +
        '    </div><div class="tiny-note" data-role="sizeNote"></div></div>' +
        api.recCard() +
        '  <div class="p-card"><div class="btn-row">' +
        '    <button type="button" class="btn ghost btn-sm" data-role="undo">↩ 무르기</button>' +
        '    <button type="button" class="btn ghost btn-sm" data-role="restart">↺ 새 게임</button>' +
        '  </div></div>' +
        '</aside>';

      var svg = stage.querySelector('[data-role="board"]');
      var turnIc = stage.querySelector('[data-role="turnIc"]');
      var turnTxt = stage.querySelector('[data-role="turnTxt"]');
      var turnSub = stage.querySelector('[data-role="turnSub"]');
      var undoBtn = stage.querySelector('[data-role="undo"]');
      var restartBtn = stage.querySelector('[data-role="restart"]');
      var sideCard = stage.querySelector('[data-role="sideCard"]');
      var sideSeg = stage.querySelector('[data-role="sideSeg"]');
      var sideNote = stage.querySelector('[data-role="sideNote"]');
      var sizeSeg = stage.querySelector('[data-role="sizeSeg"]');
      var sizeNote = stage.querySelector('[data-role="sizeNote"]');

      var b = [], turn = 'X', over = false, history = [], aiTimer = null, lastMove = null, winCells = null, aiThinking = false;
      var myColor = 'X', sideChosen = false;
      var boardKey = defaultBoardFor(api.mode);

      function cfg() { return BOARDS[boardKey] || BOARDS.big; }
      function emptyBoard(n) { var g = []; for (var r = 0; r < n; r++) { var row = []; for (var c = 0; c < n; c++) row.push(''); g.push(row); } return g; }
      function isAIMode() { return api.mode !== '2p'; }
      function aiColor() { return myColor === 'X' ? 'O' : 'X'; }
      function humanTurn() { return !isAIMode() || turn === myColor; }

      function px(i) { return cfg().MARGIN + i * cfg().PITCH; }

      function drawBoardBase() {
        var G = cfg(), i;
        var s = '<defs>' +
          '<radialGradient id="okBlack" cx="35%" cy="30%" r="80%"><stop offset="0" stop-color="#6f7585"/><stop offset=".55" stop-color="#1f232c"/><stop offset="1" stop-color="#07090d"/></radialGradient>' +
          '<radialGradient id="okWhite" cx="35%" cy="30%" r="80%"><stop offset="0" stop-color="#ffffff"/><stop offset=".55" stop-color="#eef1f6"/><stop offset="1" stop-color="#bcc4d2"/></radialGradient>' +
          '<linearGradient id="okWood" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#eecb8c"/><stop offset=".55" stop-color="#dbaa63"/><stop offset="1" stop-color="#c48f4f"/></linearGradient>' +
          '</defs><rect x="0" y="0" width="450" height="450" rx="14" fill="url(#okWood)"/>';
        for (i = 0; i < G.N; i++) {
          var p = G.MARGIN + i * G.PITCH;
          var edge = (i === 0 || i === G.N - 1);
          s += '<line data-grid="h" x1="' + G.MARGIN + '" y1="' + p + '" x2="' + (VB - G.MARGIN) + '" y2="' + p + '" stroke="#6e4a22" stroke-width="' + (edge ? (G.N === 11 ? 2.8 : 2.2) : (G.N === 11 ? 1.4 : 1.1)) + '" opacity=".8"/>';
          s += '<line data-grid="v" x1="' + p + '" y1="' + G.MARGIN + '" x2="' + p + '" y2="' + (VB - G.MARGIN) + '" stroke="#6e4a22" stroke-width="' + (edge ? (G.N === 11 ? 2.8 : 2.2) : (G.N === 11 ? 1.4 : 1.1)) + '" opacity=".8"/>';
        }
        G.STARS.forEach(function (pt) {
          s += '<circle data-star="1" cx="' + (G.MARGIN + pt[1] * G.PITCH) + '" cy="' + (G.MARGIN + pt[0] * G.PITCH) + '" r="' + (G.N === 11 ? 4.6 : 3.6) + '" fill="#5a3b18"/>';
        });
        s += '<g data-role="stones"></g><g data-role="marks"></g>';
        svg.innerHTML = s;
      }

      function drawStones() {
        var G = cfg();
        var g = svg.querySelector('[data-role="stones"]'), m = svg.querySelector('[data-role="marks"]');
        var html = '';
        for (var r = 0; r < G.N; r++) for (var c = 0; c < G.N; c++) {
          if (!b[r][c]) continue;
          html += '<circle cx="' + px(c) + '" cy="' + px(r) + '" r="' + G.R + '" fill="url(#' + (b[r][c] === 'X' ? 'okBlack' : 'okWhite') + ')" stroke="' + (b[r][c] === 'X' ? '#05070a' : '#aeb7c6') + '" stroke-width="' + (G.N === 11 ? 1.2 : 1) + '"/>';
        }
        g.innerHTML = html;
        var mh = '';
        if (lastMove && b[lastMove.r] && b[lastMove.r][lastMove.c]) {
          mh += '<circle data-mark="last" cx="' + px(lastMove.c) + '" cy="' + px(lastMove.r) + '" r="' + G.LAST_R + '" fill="none" stroke="' + (b[lastMove.r][lastMove.c] === 'X' ? '#ffd84d' : '#e5484d') + '" stroke-width="' + (G.N === 11 ? 3 : 2.5) + '"/>';
        }
        if (winCells) {
          winCells.forEach(function (w) {
            mh += '<circle data-mark="win" cx="' + px(w.c) + '" cy="' + px(w.r) + '" r="' + G.WIN_R + '" fill="none" stroke="#ffd84d" stroke-width="' + (G.N === 11 ? 3.8 : 3) + '"/>';
          });
        }
        m.innerHTML = mh;
      }

      function updateSizeUI() {
        sizeSeg.querySelectorAll('[data-size]').forEach(function (btn) {
          var k = btn.getAttribute('data-size');
          var on = k === boardKey;
          btn.classList.toggle('on', on); btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        sizeNote.textContent = boardKey === 'small' ? '11×11 · 칸이 넓고 돌이 커요' : '15×15 · 기본 바둑판';
      }
      function updateSideUI() {
        sideCard.hidden = !isAIMode();
        sideSeg.querySelectorAll('[data-side]').forEach(function (btn) {
          var on = btn.getAttribute('data-side') === myColor;
          btn.classList.toggle('on', on); btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        sideNote.textContent = myColor === 'X' ? '흑 · 내가 먼저 둬요' : '백 · AI(흑)가 먼저 둬요';
      }
      function showSideChooser() {
        api.overlay({
          emoji: '🎯', title: '내 말을 골라요!', msg: '전통 규칙대로 흑이 먼저 둬요.\n백을 고르면 AI가 먼저 둬요.',
          buttons: [
            { label: '⚫ 흑 · 내가 먼저', cls: 'warm', fn: function () { chooseSide('X'); } },
            { label: '⚪ 백 · AI 먼저', cls: 'ghost', fn: function () { chooseSide('O'); } }
          ]
        });
      }
      function chooseSide(c) {
        myColor = (c === 'O') ? 'O' : 'X'; sideChosen = true;
        updateSideUI(); newGame();
      }

      function render() {
        drawStones();
        turnIc.className = 'stone-ic ' + (turn === 'X' ? 'black' : 'white');
        if (over) {
          turnTxt.textContent = '게임 끝!';
          turnSub.textContent = winCells ? (winnerLabel() + ' 승리!') : '무승부!';
        } else if (isAIMode()) {
          turnTxt.textContent = humanTurn() ? '내 차례' : 'AI가 생각 중…';
          var colLbl = turn === 'X' ? '흑' : '백';
          turnSub.textContent = humanTurn() ? (colLbl + ' · 나(사람)') : (colLbl + ' · AI ' + api.modeLabel(api.mode).replace('AI ', ''));
        } else {
          turnTxt.textContent = turn === 'X' ? '흑 차례' : '백 차례';
          turnSub.textContent = '2인용 대결';
        }
        undoBtn.disabled = aiThinking || !history.length;
      }
      function winnerLabel() {
        if (api.mode === '2p') return turn === 'X' ? '흑' : '백';
        return turn === myColor ? '나' : 'AI';
      }

      function newGame() {
        if (aiTimer) { clearTimeout(aiTimer); aiTimer = null; }
        api.stopThink(); api.closeOverlay();
        var G = cfg();
        b = emptyBoard(G.N); turn = 'X'; over = false; history = []; lastMove = null; winCells = null; aiThinking = false;
        updateSideUI(); updateSizeUI(); drawBoardBase(); render();
        if (isAIMode() && !sideChosen) { showSideChooser(); return; }
        startTurn();
      }

      function startTurn() {
        if (over) { render(); return; }
        if (isAIMode() && turn === aiColor()) {
          api.stopThink(); aiThinking = true; render();
          aiTimer = setTimeout(function () {
            aiTimer = null; aiThinking = false;
            if (over) return;
            var mv = aiChoose(b, aiColor(), api.mode);
            if (mv) play(mv.r, mv.c, aiColor());
          }, 380);
        } else {
          render();
          api.beginThink(function () {
            if (over) return;
            api.toast('⏰ 생각 시간이 끝나서 대신 놓았어요!', 1600);
            var mv = aiChoose(b, turn, 'normal');
            if (mv) play(mv.r, mv.c, turn);
          });
        }
      }

      function play(r, c, p) {
        if (over || b[r][c]) return;
        api.stopThink();
        b[r][c] = p; history.push({ r: r, c: c, p: p }); lastMove = { r: r, c: c };
        if (checkWin(b, r, c, p)) {
          over = true;
          winCells = [];
          for (var d = 0; d < 4; d++) {
            var cells = [{ r: r, c: c }];
            for (var s = -1; s <= 1; s += 2) {
              var rr = r + DIRS[d][0] * s, cc = c + DIRS[d][1] * s;
              while (inB(b.length, rr, cc) && b[rr][cc] === p) { cells.push({ r: rr, c: cc }); rr += DIRS[d][0] * s; cc += DIRS[d][1] * s; }
            }
            if (cells.length >= 5) { winCells = cells; break; }
          }
          turn = p;
          render();
          finish(p);
          return;
        }
        var full = true;
        for (var rr2 = 0; rr2 < b.length && full; rr2++) for (var cc2 = 0; cc2 < b.length; cc2++) if (!b[rr2][cc2]) { full = false; break; }
        if (full) { over = true; render(); finish(null); return; }
        turn = p === 'X' ? 'O' : 'X';
        render();
        startTurn();
      }

      function finish(winner) {
        var result;
        if (isAIMode()) result = winner === myColor ? 'w' : winner === aiColor() ? 'l' : 'd';
        else result = winner === 'X' ? 'w' : winner === 'O' ? 'l' : 'd';
        api.record(result);
        var emoji = result === 'w' ? '🏆' : result === 'l' ? '💪' : '🤝';
        var title = result === 'w' ? (api.mode === '2p' ? '흑 승리!' : '내가 이겼어요!') : result === 'l' ? (api.mode === '2p' ? '백 승리!' : '아쉽게 졌어요!') : '무승부!';
        var msg = result === 'w' ? '오목! 멋져요!' : result === 'l' ? '다음엔 이길 수 있어요!' : '판이 가득 찼어요. 다시 도전!';
        setTimeout(function () {
          api.overlay({
            emoji: emoji, title: title, msg: msg,
            buttons: [
              { label: '↺ 다시 하기', cls: 'warm', fn: newGame },
              { label: '홈으로', cls: 'ghost', fn: function () { location.hash = '#/'; } }
            ]
          });
        }, 420);
      }

      function eventToCell(ev) {
        var G = cfg();
        var rect = svg.getBoundingClientRect();
        var vx = (ev.clientX - rect.left) / rect.width * VB;
        var vy = (ev.clientY - rect.top) / rect.height * VB;
        var c = Math.round((vx - G.MARGIN) / G.PITCH), r = Math.round((vy - G.MARGIN) / G.PITCH);
        if (!inB(G.N, r, c)) return null;
        if (Math.hypot(vx - px(c), vy - px(r)) > G.HIT) return null;
        return { r: r, c: c };
      }

      function onBoardClick(ev) {
        if (over || aiThinking || !humanTurn()) return;
        var cell = eventToCell(ev);
        if (!cell || b[cell.r][cell.c]) return;
        play(cell.r, cell.c, turn);
      }

      function undo() {
        if (over || aiThinking || !history.length) return;
        api.stopThink();
        if (isAIMode()) {
          if (history.length && history[history.length - 1].p === myColor) {
            history.pop();
            if (history.length && history[history.length - 1].p === aiColor()) history.pop();
          } else {
            // 내 차례: AI 응수 + 내 마지막 수를 한 쌍으로 되돌림
            if (history.length && history[history.length - 1].p === aiColor()) history.pop();
            if (history.length && history[history.length - 1].p === myColor) history.pop();
          }
        } else {
          history.pop();
        }
        b = emptyBoard(cfg().N);
        history.forEach(function (m) { b[m.r][m.c] = m.p; });
        lastMove = history.length ? { r: history[history.length - 1].r, c: history[history.length - 1].c } : null;
        winCells = null; over = false;
        turn = history.length ? (history[history.length - 1].p === 'X' ? 'O' : 'X') : 'X';
        if (aiTimer) { clearTimeout(aiTimer); aiTimer = null; }
        aiThinking = false;
        render();
        startTurn();
      }

      sideSeg.querySelectorAll('[data-side]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var c = btn.getAttribute('data-side');
          if (!isAIMode()) return;
          if (c === myColor && sideChosen) { newGame(); return; }
          chooseSide(c);
        });
      });
      sizeSeg.querySelectorAll('[data-size]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var k = btn.getAttribute('data-size');
          if (k === boardKey) return;
          boardKey = k;
          newGame();
        });
      });
      svg.addEventListener('click', onBoardClick);
      undoBtn.addEventListener('click', undo);
      restartBtn.addEventListener('click', function () {
        api.overlay({ emoji: '🔄', title: '새 게임을 시작할까요?', msg: '', buttons: [{ label: '새 게임', cls: 'warm', fn: newGame }, { label: '취소', cls: 'ghost', fn: function () { } }] });
      });
      api.on('mode', function (m) {
        boardKey = defaultBoardFor(m);
        newGame();
      });
      api.on('think', function () {
        if (over || !humanTurn()) return;
        api.beginThink(function () {
          if (over) return;
          api.toast('⏰ 시간 초과!', 1200);
          var mv = aiChoose(b, turn, 'normal');
          if (mv) play(mv.r, mv.c, turn);
        });
      });
      updateSideUI(); updateSizeUI();
      return function () {
        if (aiTimer) clearTimeout(aiTimer);
        api.stopThink();
      };
    }
  });
})();
