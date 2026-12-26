/* ⑩ 오목 — 고전 나무 바둑판, AI 쉬움/보통/어려움 + 2인용 + 🎯 연습(자유 연습·스킬 연습)
   v1.1: AI 대결 시 내 말(흑/백)을 고르고 시작 · 전통 규칙대로 흑 선공(내가 백이면 AI가 먼저)
   v1.2: 난이도 차이를 분명히 — 쉬움은 돌 근처·변두리 금지 + 3목/4목 방어에 적당한 빈틈(아이도 이길 수 있게),
   보통은 대부분 방어하되 가끔 빈틈, 어려움은 열린 4목·4목을 모두 막고 2수 앞까지 읽는다
   v1.3(2026-12-26): 🎯 연습모드(순한 연습 AI 자유 연습 · 💡 힌트 · 무르기 + 초2 눈높이 오목 스킬 연습 12문제)
   · AI 쉬움 완화(초반엔 서둘러 끝내지 않고 방어율↓) · 판 크기 11×11(넓은 칸, 쉬움·연습 기본)/15×15(보통·어려움·2인용 기본) + 판 크기 직접 선택 */
(function () {
  'use strict';
  var BP = window.BP;
  var VB = 450;
  var DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];

  // 패턴 점수
  var S_WIN = 10000000, S_OPEN4 = 1000000, S_FOUR = 100000, S_OPEN3 = 20000, S_THREE = 2000;
  var S_OPEN2 = 800, S_TWO = 150, S_OPEN1 = 20, S_ONE = 4;

  // 판 크기 — easy·practice 기본 11×11(칸 넓고 돌 큼직), normal·hard·2p 기본 15×15
  var BOARDS = {
    small: { key: 'small', label: '11×11 넓은 칸', N: 11, MARGIN: 25, PITCH: 40, R: 17.5, LAST_R: 6.5, WIN_R: 19.6, HIT: 32, STARS: [[2, 2], [2, 8], [8, 2], [8, 8], [5, 5]] },
    big: { key: 'big', label: '15×15 기본', N: 15, MARGIN: 15, PITCH: 30, R: 13.2, LAST_R: 5, WIN_R: 14.5, HIT: 24, STARS: [[3, 3], [3, 11], [11, 3], [11, 11], [7, 7]] }
  };
  function defaultBoardFor(mode) { return (mode === 'easy' || mode === 'practice') ? 'small' : 'big'; }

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

  /* ---------- 🎯 연습(자유 연습) 순한 연습 AI ----------
     - AI가 5목으로 이기지 않는다 · 스스로 4목 이상을 만들지 않는다
     - 아이의 5목 완성 자리는 막지 않는다 · 4목 위협 자리 18%, 열린 3목 8%만 가끔 막는다
     - 그 외에는 가까운 주변에 적당히(무작위 가미) 둔다 */
  function practiceChoose(b, me, opp, scored) {
    var pool = scored.slice();
    var noWin = pool.filter(function (x) { return x.atk < S_WIN; });
    if (noWin.length) pool = noWin;
    var calm = pool.filter(function (x) { return x.atk < S_FOUR; });
    if (calm.length) pool = calm;
    var noBlockWin = pool.filter(function (x) { return x.def < S_WIN; });
    if (noBlockWin.length) pool = noBlockWin;

    var defFour = pool.filter(function (x) { return x.def >= S_FOUR && x.def < S_WIN; });
    if (defFour.length) {
      if (Math.random() < 0.18) return pickOne(bestBy(defFour, function (x) { return x.atk + x.def * 0.2; }));
      var alt4 = pool.filter(function (x) { return x.def < S_FOUR; });
      if (alt4.length) pool = alt4;
    }
    var defOpen3 = pool.filter(function (x) { return x.def >= S_OPEN3 && x.def < S_FOUR; });
    if (defOpen3.length) {
      if (Math.random() < 0.08) return pickOne(bestBy(defOpen3, function (x) { return x.atk + x.def * 0.2; }));
      var alt3 = pool.filter(function (x) { return x.def < S_OPEN3; });
      if (alt3.length) pool = alt3;
    }
    pool.forEach(function (x) {
      x.total = catScore(x.atk) * 26 + catScore(x.def) * 6 + (near1(b, x.r, x.c) ? 24 : 0) + Math.random() * 140;
    });
    pool.sort(function (a, b2) { return b2.total - a.total; });
    return pickOne(pool[0]);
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

    if (level === 'practice') return practiceChoose(b, me, opp, scored);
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

  /* ---------- 💡 힌트(자유 연습): 지금 두기 좋은 자리 1곳 + 짧은 이유 ---------- */
  function hintFor(b, me) {
    var opp = me === 'X' ? 'O' : 'X';
    var cands = candidates(b);
    if (!cands.length) return null;
    var best = null, bestRank = 99, bestVal = -1;
    for (var i = 0; i < cands.length; i++) {
      var r = cands[i].r, c = cands[i].c;
      var atk = scorePoint(b, r, c, me), def = scorePoint(b, r, c, opp);
      var rank, text;
      if (countStones(b) === 0) { rank = 11; text = '가운데 자리에 두면 좋아요!'; }
      else if (atk >= S_WIN) { rank = 1; text = '여기에 두면 5목 완성! 이겨요!'; }
      else if (def >= S_WIN) { rank = 2; text = '상대가 5목을 만들려는 자리예요. 여기를 막아요!'; }
      else if (atk >= S_OPEN4) { rank = 3; text = '여기에 두면 열린 4목! 다음 수에 이겨요!'; }
      else if (atk >= S_FOUR) { rank = 4; text = '여기에 두면 4목이 돼요! 상대가 막아야 해요!'; }
      else if (def >= S_OPEN4) { rank = 5; text = '상대의 열린 4목을 막는 자리예요!'; }
      else if (def >= S_FOUR) { rank = 6; text = '상대의 4목을 막는 자리예요!'; }
      else if (atk >= S_OPEN3) { rank = 7; text = '여기에 두면 양쪽이 열린 3목이 돼요!'; }
      else if (def >= S_OPEN3) { rank = 8; text = '상대의 열린 3목을 막는 자리예요!'; }
      else if (atk >= S_THREE) { rank = 9; text = '여기에 두면 3목이 돼요!'; }
      else if (atk >= S_OPEN2) { rank = 10; text = '여기에 두면 2목이 돼요! 다음에 3목을 노려요!'; }
      else if (atk >= S_TWO) { rank = 10; text = '여기에 두면 2목이 돼요!'; }
      else { rank = 11; text = '여기에 두면 모양을 만들기 좋아요!'; }
      var val = atk + def * 0.8;
      if (rank < bestRank || (rank === bestRank && val > bestVal)) {
        bestRank = rank; bestVal = val; best = { r: r, c: c, text: text };
      }
    }
    return best;
  }

  /* ---------- 🎯 스킬 연습: 초2 눈높이 핵심 스킬 5종 · 11×11 보드 12문제 ----------
     모든 문제의 answers 는 실제 패턴 판정(evalSkill)을 통과하는 자리만 적었다. */
  var SKILLS = [
    {
      key: 'open3', name: '열린 3목 만들기', desc: '양쪽 끝이 모두 비어 있는 3목을 만들어 보세요!',
      hint: '여기에 두면 양쪽이 열린 3목이 돼요!',
      problems: [
        { moves: [[5, 3, 'X'], [5, 4, 'X'], [3, 7, 'O'], [7, 3, 'O']], answers: [[5, 2], [5, 5]] },
        { moves: [[3, 5, 'X'], [4, 5, 'X'], [7, 7, 'O'], [6, 2, 'O']], answers: [[2, 5], [5, 5]] },
        { moves: [[4, 4, 'X'], [5, 5, 'X'], [2, 8, 'O'], [8, 2, 'O']], answers: [[3, 3], [6, 6]] }
      ]
    },
    {
      key: 'fourthree', name: '4·3 (사삼) 필승 수', desc: '한 수로 4목과 열린 3목을 동시에 만들어요!',
      hint: '여기에 두면 4목과 열린 3목이 동시에 생겨요!',
      problems: [
        { moves: [[5, 2, 'X'], [5, 3, 'X'], [5, 4, 'X'], [3, 5, 'X'], [4, 5, 'X'], [5, 1, 'O'], [8, 8, 'O'], [2, 8, 'O']], answers: [[5, 5]] },
        { moves: [[4, 4, 'X'], [5, 5, 'X'], [6, 6, 'X'], [7, 8, 'X'], [7, 9, 'X'], [3, 3, 'O'], [2, 7, 'O'], [9, 9, 'O']], answers: [[7, 7]] }
      ]
    },
    {
      key: 'fourfour', name: '4·4 (쌍사) 필승 수', desc: '한 수로 4목을 두 방향에 동시에 만들어요!',
      hint: '여기에 두면 4목이 두 방향으로 동시에 생겨요!',
      problems: [
        { moves: [[5, 2, 'X'], [5, 3, 'X'], [5, 4, 'X'], [2, 5, 'X'], [3, 5, 'X'], [4, 5, 'X'], [5, 1, 'O'], [1, 5, 'O'], [8, 8, 'O'], [8, 2, 'O']], answers: [[5, 5]] },
        { moves: [[2, 2, 'X'], [3, 3, 'X'], [4, 4, 'X'], [3, 7, 'X'], [4, 6, 'X'], [6, 4, 'X'], [1, 1, 'O'], [2, 8, 'O'], [8, 8, 'O'], [8, 2, 'O']], answers: [[5, 5]] }
      ]
    },
    {
      key: 'defense', name: '위험 막기', desc: '상대의 열린 3목·4목을 한 수로 막아요!',
      hint: '여기에 두면 상대의 위협을 막을 수 있어요!',
      problems: [
        { moves: [[2, 3, 'X'], [2, 4, 'X'], [5, 4, 'O'], [5, 5, 'O'], [5, 6, 'O']], answers: [[5, 3], [5, 7]] },
        { moves: [[2, 7, 'X'], [5, 5, 'X'], [6, 5, 'X'], [3, 7, 'O'], [4, 7, 'O'], [5, 7, 'O'], [6, 7, 'O']], answers: [[7, 7]] }
      ]
    },
    {
      key: 'make5', name: '5목 완성하기', desc: '대각선·세로에서 다섯 알을 한 수로 완성해요!',
      hint: '여기에 두면 5목이 완성돼요!',
      problems: [
        { moves: [[3, 3, 'X'], [4, 4, 'X'], [5, 5, 'X'], [6, 6, 'X'], [2, 2, 'O'], [2, 7, 'O'], [3, 8, 'O']], answers: [[7, 7]] },
        { moves: [[1, 5, 'X'], [2, 5, 'X'], [4, 5, 'X'], [5, 5, 'X'], [7, 3, 'O'], [8, 4, 'O']], answers: [[3, 5]] },
        { moves: [[2, 7, 'X'], [3, 6, 'X'], [5, 4, 'X'], [6, 3, 'X'], [8, 8, 'O'], [2, 2, 'O']], answers: [[4, 5]] }
      ]
    }
  ];
  var SKILL_FLAT = [];
  SKILLS.forEach(function (s) { s.problems.forEach(function (p, i) { SKILL_FLAT.push({ skill: s, problem: p, localIdx: i }); }); });

  function maxAtk(b, p) {
    var cs = candidates(b), m = 0;
    for (var i = 0; i < cs.length; i++) { var s = scorePoint(b, cs[i].r, cs[i].c, p); if (s > m) m = s; }
    return m;
  }
  // 열린 3목 만들기: (r,c)에 두면 한 방향 이상에서 양 끝이 열린 정확히 3목이 되고, 4목·5목은 만들지 않는다
  function isOpen3(bBefore, r, c, me) {
    if (bBefore[r][c]) return false;
    var nb = copyBoard(bBefore); nb[r][c] = me;
    var ls = linesThrough(nb, r, c, me), o3 = 0;
    for (var i = 0; i < ls.length; i++) {
      if (ls[i][0] >= 4) return false;
      if (ls[i][0] === 3 && ls[i][1] === 2) o3++;
    }
    return o3 >= 1;
  }
  // 4·3(사삼): 한 수로 4목(한쪽이라도 열림)과 양 끝이 열린 3목을 동시에 만든다
  function isFourThree(bBefore, r, c, me) {
    if (bBefore[r][c]) return false;
    var nb = copyBoard(bBefore); nb[r][c] = me;
    var ls = linesThrough(nb, r, c, me), has4 = false, has3 = false;
    for (var i = 0; i < ls.length; i++) {
      if (ls[i][0] >= 5) return false;
      if (ls[i][0] === 4 && ls[i][1] >= 1) has4 = true;
      if (ls[i][0] === 3 && ls[i][1] === 2) has3 = true;
    }
    return has4 && has3;
  }
  // 4·4(쌍사): 한 수로 4목을 두 방향 이상에 동시에 만든다
  function isFourFour(bBefore, r, c, me) {
    if (bBefore[r][c]) return false;
    var nb = copyBoard(bBefore); nb[r][c] = me;
    var ls = linesThrough(nb, r, c, me), fours = 0;
    for (var i = 0; i < ls.length; i++) {
      if (ls[i][0] >= 5) return false;
      if (ls[i][0] === 4 && ls[i][1] >= 1) fours++;
    }
    return fours >= 2;
  }
  // 위험 막기: 상대에게 열린 3목·4목·5목 위협(before >= S_OPEN4)이 있었는데, 두고 나니 상대의 최선 위협이 열린 4목·5목 아래로 떨어져야 한다
  function isDefense(bBefore, r, c, me) {
    if (bBefore[r][c]) return false;
    var opp = me === 'X' ? 'O' : 'X';
    var before = maxAtk(bBefore, opp);
    if (before < S_OPEN4) return false;
    var nb = copyBoard(bBefore); nb[r][c] = me;
    var after = maxAtk(nb, opp);
    return after < S_OPEN4 && after < S_WIN;
  }
  // 5목 완성하기: (r,c)에 두면 가로·세로·대각선 어느 방향이든 5목 이상이 된다
  function isMake5(bBefore, r, c, me) {
    if (bBefore[r][c]) return false;
    var nb = copyBoard(bBefore); nb[r][c] = me;
    return checkWin(nb, r, c, me);
  }
  function evalSkill(key, bBefore, r, c, me) {
    me = me || 'X';
    if (!inB(bBefore.length, r, c) || bBefore[r][c]) return false;
    if (key === 'open3') return isOpen3(bBefore, r, c, me);
    if (key === 'fourthree') return isFourThree(bBefore, r, c, me);
    if (key === 'fourfour') return isFourFour(bBefore, r, c, me);
    if (key === 'defense') return isDefense(bBefore, r, c, me);
    if (key === 'make5') return isMake5(bBefore, r, c, me);
    return false;
  }

  // 테스트용 (AI·힌트·스킬 판정 검증)
  BP._omokAI = {
    choose: aiChoose, score: scorePoint, candidates: candidates, hint: hintFor,
    evalSkill: evalSkill, SKILLS: SKILLS, SKILL_FLAT: SKILL_FLAT, BOARDS: BOARDS, defaultBoardFor: defaultBoardFor,
    S: { WIN: S_WIN, OPEN4: S_OPEN4, FOUR: S_FOUR, OPEN3: S_OPEN3 }
  };

  var STONES_SVG = '<svg class="stones-ic" viewBox="0 0 44 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#1f232c" stroke="#05070a" stroke-width="1.5"/><circle cx="9" cy="8" r="3" fill="#6f7585" opacity=".85"/><circle cx="31" cy="12" r="10" fill="#fff" stroke="#9aa4b8" stroke-width="1.5"/><circle cx="28" cy="8" r="3" fill="#e4e9f2"/></svg>';

  BP.register('omok', {
    emoji: STONES_SVG, title: '오목', theme: '고전 나무 바둑판', bodyClass: 'omok-page', kind: 'board',
    modes: BP.MODES.concat([{ key: 'practice', label: '🎯 연습' }]),
    mount: function (stage, api) {
      stage.innerHTML =
        '<section class="ok-wrap"><div class="ok-board">' +
        '  <svg data-role="board" viewBox="0 0 450 450"></svg>' +
        '</div></section>' +
        '<aside class="panel">' +
        '  <div class="p-card"><div class="p-title">🪵 다섯 알을 먼저!</div>' +
        '    <div class="turn-box pk-turnbox" style="margin-top:8px"><span class="stone-ic black" data-role="turnIc"></span>' +
        '    <div class="turn-txt"><b data-role="turnTxt">내 차례</b><span data-role="turnSub">흑 · 나(사람)</span></div></div>' +
        '    <div class="pk-pill" style="margin-top:10px"><span class="turn-pill" data-bp-think>🕰 제한 없음</span></div></div>' +
        '  <div class="p-card" data-role="practiceCard" hidden><div class="p-label">🎯 연습 방법</div>' +
        '    <div class="seg pk-seg" data-role="practiceSeg" role="group" aria-label="연습 방법">' +
        '      <button type="button" class="seg-btn" data-pp="free">자유 연습</button>' +
        '      <button type="button" class="seg-btn" data-pp="skill">스킬 연습</button>' +
        '    </div>' +
        '    <div class="pk-skill" data-role="skillBox" hidden>' +
        '      <div class="pk-skill-head"><b data-role="skillTitle"></b><span data-role="skillNum"></span></div>' +
        '      <div class="pk-skill-desc" data-role="skillDesc"></div>' +
        '      <div class="pk-skill-msg" data-role="skillMsg" aria-live="polite"></div>' +
        '      <button type="button" class="btn warm btn-sm pk-next" data-role="nextProblem" hidden>다음 문제 →</button>' +
        '    </div>' +
        '    <div class="pk-hint" data-role="hintText" hidden></div>' +
        '  </div>' +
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
        '    <button type="button" class="btn ghost btn-sm" data-role="hint" hidden>💡 힌트</button>' +
        '    <button type="button" class="btn ghost btn-sm" data-role="undo">↩ 무르기</button>' +
        '  </div><div class="btn-row pk-btnrow2" style="margin-top:7px">' +
        '    <button type="button" class="btn ghost btn-sm" data-role="restart">↺ 새 게임</button>' +
        '  </div></div>' +
        '</aside>';

      var svg = stage.querySelector('[data-role="board"]');
      var turnIc = stage.querySelector('[data-role="turnIc"]');
      var turnTxt = stage.querySelector('[data-role="turnTxt"]');
      var turnSub = stage.querySelector('[data-role="turnSub"]');
      var undoBtn = stage.querySelector('[data-role="undo"]');
      var hintBtn = stage.querySelector('[data-role="hint"]');
      var restartBtn = stage.querySelector('[data-role="restart"]');
      var sideCard = stage.querySelector('[data-role="sideCard"]');
      var sideSeg = stage.querySelector('[data-role="sideSeg"]');
      var sideNote = stage.querySelector('[data-role="sideNote"]');
      var practiceCard = stage.querySelector('[data-role="practiceCard"]');
      var practiceSeg = stage.querySelector('[data-role="practiceSeg"]');
      var skillBox = stage.querySelector('[data-role="skillBox"]');
      var skillTitle = stage.querySelector('[data-role="skillTitle"]');
      var skillNum = stage.querySelector('[data-role="skillNum"]');
      var skillDesc = stage.querySelector('[data-role="skillDesc"]');
      var skillMsg = stage.querySelector('[data-role="skillMsg"]');
      var nextBtn = stage.querySelector('[data-role="nextProblem"]');
      var hintText = stage.querySelector('[data-role="hintText"]');
      var sizeSeg = stage.querySelector('[data-role="sizeSeg"]');
      var sizeNote = stage.querySelector('[data-role="sizeNote"]');
      var thinkPill = stage.querySelector('[data-bp-think]');
      var recLabelEl = stage.querySelector('[data-bp-rec-label]');
      var recCardEl = recLabelEl ? recLabelEl.closest('.p-card') : null;

      var b = [], turn = 'X', over = false, history = [], aiTimer = null, lastMove = null, winCells = null, aiThinking = false;
      var myColor = 'X', sideChosen = false;
      var boardKey = defaultBoardFor(api.mode);
      var practiceKind = 'free';   // 'free' | 'skill'
      var skillIndex = 0, skillSolved = false, skillWrongPending = false, skillWrongTimer = null;
      var hint = null;

      function cfg() { return BOARDS[boardKey] || BOARDS.big; }
      function emptyBoard(n) { var g = []; for (var r = 0; r < n; r++) { var row = []; for (var c = 0; c < n; c++) row.push(''); g.push(row); } return g; }
      function isPractice() { return api.mode === 'practice'; }
      function skillActive() { return api.mode === 'practice' && practiceKind === 'skill'; }
      function isAIMode() { return api.mode !== '2p'; }
      function isFreeAI() { return isAIMode() && !skillActive(); }
      function aiColor() { return myColor === 'X' ? 'O' : 'X'; }
      function humanTurn() { if (skillActive()) return true; return !isAIMode() || turn === myColor; }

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
        if (hint && inB(G.N, hint.r, hint.c)) {
          mh += '<circle class="ok-hint-ring" data-role="hintRing" cx="' + px(hint.c) + '" cy="' + px(hint.r) + '" r="' + (G.R + 2.5) + '" fill="rgba(70,145,255,.20)" stroke="#2f7de1" stroke-width="' + (G.N === 11 ? 3.6 : 3) + '" stroke-dasharray="' + (G.N === 11 ? '7 5' : '5 4') + '"/>';
        }
        m.innerHTML = mh;
      }

      function updateSizeUI() {
        var isS = skillActive();
        sizeSeg.querySelectorAll('[data-size]').forEach(function (btn) {
          var k = btn.getAttribute('data-size');
          var on = k === boardKey;
          btn.classList.toggle('on', on); btn.setAttribute('aria-pressed', on ? 'true' : 'false');
          btn.classList.toggle('off', isS && k !== 'small');
        });
        sizeNote.textContent = isS ? '스킬 연습은 11×11 판이에요' : (boardKey === 'small' ? '11×11 · 칸이 넓고 돌이 커요' : '15×15 · 기본 바둑판');
      }
      function updateHintUI() {
        var show = isPractice() && !!hint;
        hintText.hidden = !show;
        if (show) hintText.textContent = '💡 ' + hint.text;
      }
      function updateSkillUI() {
        var flat = SKILL_FLAT[skillIndex];
        if (!flat) return;
        skillTitle.textContent = flat.skill.name;
        skillDesc.textContent = flat.skill.desc;
        skillNum.textContent = (flat.localIdx + 1) + ' / ' + flat.skill.problems.length + ' 문제';
        if (skillSolved) {
          var last = skillIndex >= SKILL_FLAT.length - 1;
          skillMsg.classList.remove('bad');
          skillMsg.textContent = last ? '🎉 모든 스킬 문제를 다 풀었어요! 정말 멋져요!' : '정답이에요! 멋져요! 🎉';
          nextBtn.hidden = false;
          nextBtn.textContent = last ? '처음부터 다시 →' : '다음 문제 →';
        } else {
          nextBtn.hidden = true;
        }
      }
      function updatePracticeUI() {
        var isP = isPractice(), isS = skillActive();
        practiceCard.hidden = !isP;
        skillBox.hidden = !isS;
        if (recCardEl) recCardEl.hidden = isP;
        sideCard.hidden = !isFreeAI();
        undoBtn.hidden = isS;
        hintBtn.hidden = !isP;
        if (thinkPill) thinkPill.hidden = isS;
        restartBtn.textContent = isS ? '↺ 이 문제 다시' : '↺ 새 게임';
        practiceSeg.querySelectorAll('[data-pp]').forEach(function (btn) {
          var on = btn.getAttribute('data-pp') === practiceKind;
          btn.classList.toggle('on', on); btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        if (isS) updateSkillUI();
        updateHintUI();
        updateSizeUI();
      }
      function updateSideUI() {
        sideCard.hidden = !isFreeAI();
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
        if (skillActive()) {
          if (skillSolved) { turnTxt.textContent = '정답! 🎉'; turnSub.textContent = '멋져요! 다음 문제에 도전해 봐요'; }
          else if (skillWrongPending) { turnTxt.textContent = '다시 한 번!'; turnSub.textContent = '아쉬워요! 다시 놓아 볼까요?'; }
          else { turnTxt.textContent = '정답 자리를 찾아봐요!'; turnSub.textContent = '바둑판에서 한 곳을 눌러 보세요'; }
        } else if (over) {
          turnTxt.textContent = '게임 끝!';
          turnSub.textContent = winCells ? (winnerLabel() + ' 승리!') : '무승부!';
        } else if (isAIMode()) {
          turnTxt.textContent = humanTurn() ? '내 차례' : 'AI가 생각 중…';
          var colLbl = turn === 'X' ? '흑' : '백';
          var oppLbl = isPractice() ? '연습 친구' : ('AI ' + api.modeLabel(api.mode).replace('AI ', ''));
          turnSub.textContent = humanTurn() ? (colLbl + ' · 나(사람)') : (colLbl + ' · ' + oppLbl);
        } else {
          turnTxt.textContent = turn === 'X' ? '흑 차례' : '백 차례';
          turnSub.textContent = '2인용 대결';
        }
        undoBtn.disabled = skillActive() || aiThinking || !history.length;
        hintBtn.disabled = !isPractice() || (skillActive() ? (skillSolved || skillWrongPending) : (over || aiThinking || !humanTurn()));
        updateHintUI();
      }
      function winnerLabel() {
        if (api.mode === '2p') return turn === 'X' ? '흑' : '백';
        return turn === myColor ? '나' : (isPractice() ? '연습 친구' : 'AI');
      }

      function loadSkill(idx) {
        skillIndex = ((idx % SKILL_FLAT.length) + SKILL_FLAT.length) % SKILL_FLAT.length;
        var flat = SKILL_FLAT[skillIndex];
        boardKey = 'small';
        b = emptyBoard(BOARDS.small.N);
        flat.problem.moves.forEach(function (m) { b[m[0]][m[1]] = m[2]; });
        turn = 'X'; over = false; history = []; lastMove = null; winCells = null; aiThinking = false;
        hint = null; skillSolved = false; skillWrongPending = false;
        if (skillWrongTimer) { clearTimeout(skillWrongTimer); skillWrongTimer = null; }
        skillMsg.textContent = ''; skillMsg.classList.remove('bad');
        drawBoardBase();
        updatePracticeUI();
        render();
      }

      function newGame() {
        if (aiTimer) { clearTimeout(aiTimer); aiTimer = null; }
        if (skillWrongTimer) { clearTimeout(skillWrongTimer); skillWrongTimer = null; }
        api.stopThink(); api.closeOverlay();
        hint = null; skillWrongPending = false;
        if (skillActive()) { loadSkill(skillIndex); return; }
        var G = cfg();
        b = emptyBoard(G.N); turn = 'X'; over = false; history = []; lastMove = null; winCells = null; aiThinking = false;
        updateSideUI(); updatePracticeUI(); drawBoardBase(); render();
        if (isFreeAI() && !sideChosen && !isPractice()) { showSideChooser(); return; }
        startTurn();
      }

      function startTurn() {
        if (over || skillActive()) { render(); return; }
        if (isAIMode() && turn === aiColor()) {
          api.stopThink(); aiThinking = true; render();
          aiTimer = setTimeout(function () {
            aiTimer = null; aiThinking = false;
            if (over || skillActive()) return;
            var mv = aiChoose(b, aiColor(), api.mode);
            if (mv) play(mv.r, mv.c, aiColor());
          }, 380);
        } else {
          render();
          api.beginThink(function () {
            if (over) return;
            api.toast('⏰ 생각 시간이 끝나서 대신 놓았어요!', 1600);
            var mv = aiChoose(b, turn, api.mode === 'practice' ? 'practice' : 'normal');
            if (mv) play(mv.r, mv.c, turn);
          });
        }
      }

      function play(r, c, p) {
        if (over || b[r][c]) return;
        api.stopThink();
        hint = null;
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
        if (skillActive()) return;
        var isP = isPractice();
        var result;
        if (isAIMode()) result = winner === myColor ? 'w' : winner === aiColor() ? 'l' : 'd';
        else result = winner === 'X' ? 'w' : winner === 'O' ? 'l' : 'd';
        if (!isP) api.record(result);            // 연습모드는 승/패/무 전적에 저장하지 않는다
        var emoji = result === 'w' ? '🏆' : result === 'l' ? '💪' : '🤝';
        var title = result === 'w' ? (api.mode === '2p' ? '흑 승리!' : '내가 이겼어요!') : result === 'l' ? (api.mode === '2p' ? '백 승리!' : '아쉽게 졌어요!') : '무승부!';
        var msg = result === 'w' ? '오목! 멋져요!' : result === 'l' ? '다음엔 이길 수 있어요!' : '판이 가득 찼어요. 다시 도전!';
        if (isP) {
          title = result === 'w' ? '연습 성공! 내가 이겼어요!' : title;
          msg = result === 'w' ? '오목! 멋져요! 5목 완성!' : msg;
        }
        setTimeout(function () {
          if (isP) {
            api.overlay({
              emoji: emoji, title: title, msg: msg,
              buttons: [
                { label: '↩ 무르고 계속', cls: 'ghost', fn: undo },
                { label: '↺ 다시 하기', cls: 'warm', fn: newGame }
              ]
            });
          } else {
            api.overlay({
              emoji: emoji, title: title, msg: msg,
              buttons: [
                { label: '↺ 다시 하기', cls: 'warm', fn: newGame },
                { label: '홈으로', cls: 'ghost', fn: function () { location.hash = '#/'; } }
              ]
            });
          }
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

      function onSkillBoardClick(ev) {
        if (skillSolved || skillWrongPending) return;
        var cell = eventToCell(ev);
        if (!cell) return;
        var flat = SKILL_FLAT[skillIndex];
        if (b[cell.r][cell.c]) return;
        var ok = evalSkill(flat.skill.key, b, cell.r, cell.c, 'X');
        skillMsg.classList.remove('bad');
        skillMsg.textContent = '';
        b[cell.r][cell.c] = 'X';
        lastMove = { r: cell.r, c: cell.c };
        if (ok) {
          skillSolved = true; hint = null;
          updateSkillUI();
          render();
          api.toast('정답! 멋져요! 🎉', 1400);
        } else {
          skillWrongPending = true; hint = null;
          skillMsg.textContent = '아쉬워요! 다시 놓아 볼까요?';
          skillMsg.classList.add('bad');
          render();
          api.toast('아쉬워요! 다시 놓아 볼까요?', 1100);
          skillWrongTimer = setTimeout(function () {
            skillWrongTimer = null; skillWrongPending = false;
            if (b[cell.r][cell.c] === 'X') b[cell.r][cell.c] = '';
            lastMove = null;
            render();
          }, 750);
        }
      }

      function onBoardClick(ev) {
        if (skillActive()) { onSkillBoardClick(ev); return; }
        if (over || aiThinking || !humanTurn()) return;
        var cell = eventToCell(ev);
        if (!cell || b[cell.r][cell.c]) return;
        play(cell.r, cell.c, turn);
      }

      function undo() {
        if (skillActive() || aiThinking || !history.length) return;
        if (over && !isPractice()) return;
        api.stopThink(); api.closeOverlay();
        var wasOver = over;
        if (isAIMode()) {
          if (wasOver) {
            // 연습 종료 직후 '무르고 계속' — 방금 둔 내 수만 되돌리고 내 차례로
            if (history.length && history[history.length - 1].p === myColor) history.pop();
          } else if (history.length && history[history.length - 1].p === myColor) {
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
        winCells = null; over = false; hint = null;
        turn = history.length ? (history[history.length - 1].p === 'X' ? 'O' : 'X') : 'X';
        if (aiTimer) { clearTimeout(aiTimer); aiTimer = null; }
        aiThinking = false;
        render();
        startTurn();
      }

      sideSeg.querySelectorAll('[data-side]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var c = btn.getAttribute('data-side');
          if (!isFreeAI()) return;
          if (c === myColor && sideChosen) { newGame(); return; }
          chooseSide(c);
        });
      });
      practiceSeg.querySelectorAll('[data-pp]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var k = btn.getAttribute('data-pp');
          if (practiceKind === k) return;
          practiceKind = k;
          if (k === 'skill') boardKey = 'small';
          hint = null;
          newGame();
        });
      });
      sizeSeg.querySelectorAll('[data-size]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var k = btn.getAttribute('data-size');
          if (skillActive()) {
            if (k !== 'small') api.toast('스킬 연습은 11×11 판에서 해요!', 1400);
            return;
          }
          if (k === boardKey) return;
          boardKey = k;
          hint = null;
          newGame();
        });
      });
      hintBtn.addEventListener('click', function () {
        if (!isPractice()) return;
        if (skillActive()) {
          if (skillSolved || skillWrongPending) return;
          var flat = SKILL_FLAT[skillIndex];
          var a = flat.problem.answers[0];
          hint = { r: a[0], c: a[1], text: flat.skill.hint };
          drawStones(); updateHintUI();
          return;
        }
        if (over || aiThinking || !humanTurn()) { api.toast('내 차례에 눌러 보세요!', 1200); return; }
        var h = hintFor(b, myColor);
        if (!h) return;
        hint = h; drawStones(); updateHintUI();
      });
      nextBtn.addEventListener('click', function () {
        if (!skillSolved) return;
        loadSkill(skillIndex + 1);
      });
      svg.addEventListener('click', onBoardClick);
      undoBtn.addEventListener('click', undo);
      restartBtn.addEventListener('click', function () {
        if (skillActive()) { loadSkill(skillIndex); return; }
        api.overlay({ emoji: '🔄', title: '새 게임을 시작할까요?', msg: '', buttons: [{ label: '새 게임', cls: 'warm', fn: newGame }, { label: '취소', cls: 'ghost', fn: function () { } }] });
      });
      api.on('mode', function (m) {
        boardKey = defaultBoardFor(m);
        hint = null; skillSolved = false;
        newGame();
      });
      api.on('think', function () {
        if (over || skillActive() || !humanTurn()) return;
        api.beginThink(function () {
          if (over) return;
          api.toast('⏰ 시간 초과!', 1200);
          var mv = aiChoose(b, turn, api.mode === 'practice' ? 'practice' : 'normal');
          if (mv) play(mv.r, mv.c, turn);
        });
      });
      updateSideUI(); updatePracticeUI();
      return function () {
        if (aiTimer) clearTimeout(aiTimer);
        if (skillWrongTimer) clearTimeout(skillWrongTimer);
        api.stopThink();
      };
    }
  });
})();
