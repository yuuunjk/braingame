/* =========================================================
   두뇌 팡팡 놀이터 — 부모 잠금 · 1회 시간 설정 · 원격 잠금 해제 (guard.js)
   ---------------------------------------------------------
   · 앱에 들어오면 활성 놀이 세션(남은 시간 > 0)이나 부모 잠금 해제 창(10분)이 없으면
     부모 잠금 화면이 앱 전체를 덮는다. 세션은 localStorage(bp_guard_v1)에 남아 새로고침해도 이어진다.
   · 잠금은 4자리 비밀번호(• 마스킹 · 눌린 숫자 흔적 없는 스텔스 키패드) 또는 3×3 패턴으로 푼다.
     비상 번호는 내부에서만 통과하며 화면·안내 문구·placeholder 어디에도 쓰지 않는다.
   · 풀리면 바로 게임 목록이 아니라 '이번 회차 시간(1~30분)' 화면 → [놀이 시작!] → 상단 ⏳ MM:SS.
     0초가 되면 진행 중인 게임을 멈추고 종료 안내 → 다시 부모 잠금.
   · 원격 해제: routine-check 가 드라이브 신호 파일(2099-12-31) state.ctl.cmds 에 남기는
     { id, ts, at, targetDate, kind:'brain_unlock' } 를 5초마다(잠금 화면·백그라운드에서도) 읽어
     잠금을 바로 푼다. 같은 id 는 한 번만 적용하고, 확인 파일(2099-12-30)의 ctl 배열에 id 를 적는다.
     화면 복귀(visibilitychange · focus) 와 online 이벤트에서는 즉시 한 번 더 확인한다.
   ========================================================= */
(function () {
  'use strict';

  var K = 'bp_guard_v1';
  var SIGNAL_DAY = '2099-12-31';
  var ACK_DAY = '2099-12-30';
  var UNLOCK_MS = 10 * 60 * 1000;      // 부모가 잠금을 푼 뒤 시간을 고를 수 있는 창
  var POLL_MS = 5000;                  // 원격 신호 5초 폴링
  var POLL_TOL = 300;
  var JSONP_TIMEOUT = 12000;
  var MIN_MIN = 1, MAX_MIN = 30, DEF_MIN = 10;
  var PICK_STEPS = [5, 10, 15, 20, 25, 30];
  var SEEN_MAX = 80;
  var EMERGENCY = '1004';              // 내부 전용 — 절대 화면·문구에 쓰지 않는다

  /* ---------- storage ---------- */
  function blank() {
    return { v: 1, pin: '', pat: '', execUrl: '', unlockedUntil: 0, sessionEndAt: 0, sessionTotal: 0, sessionMin: 0, seen: [] };
  }
  var cfg = load();
  function load() {
    var c = blank();
    try {
      var o = JSON.parse(localStorage.getItem(K) || 'null');
      if (o && typeof o === 'object') {
        c.pin = typeof o.pin === 'string' ? o.pin : '';
        c.pat = typeof o.pat === 'string' ? o.pat : '';
        c.execUrl = typeof o.execUrl === 'string' ? o.execUrl : '';
        c.unlockedUntil = Math.max(0, Number(o.unlockedUntil) || 0);
        c.sessionEndAt = Math.max(0, Number(o.sessionEndAt) || 0);
        c.sessionTotal = Math.max(0, Number(o.sessionTotal) || 0);
        c.sessionMin = Math.max(0, Math.min(MAX_MIN, Math.trunc(Number(o.sessionMin) || 0)));
        c.seen = Array.isArray(o.seen) ? o.seen.map(String).slice(-SEEN_MAX) : [];
      }
    } catch (e) { c = blank(); }
    return c;
  }
  function save() { try { localStorage.setItem(K, JSON.stringify(cfg)); } catch (e) { } }

  /* ---------- helpers ---------- */
  function now() { return Date.now(); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function todayISO(d) { d = d || new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function hash(v) {
    var s = 'bp-guard|' + v + '|v1', h = 5381;
    for (var i = 0; i < s.length; i++) h = (((h << 5) + h) + s.charCodeAt(i)) >>> 0;
    return 'h' + h.toString(36);
  }
  function pinHash(p) { return hash('pin|' + p); }
  /* 원격 연결 주소 — Apps Script(/exec) 주소만. 로컬 검증용 127.0.0.1·localhost 는 허용 */
  function validExec(u) {
    u = String(u || '').trim();
    return /^https:\/\/script\.google\.com\/\S+$/i.test(u) || /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/\S+$/i.test(u);
  }
  function patHash(seq) { return hash('pat|' + seq.join('-')); }
  function clockText(ms) {
    var sec = Math.max(0, Math.ceil(ms / 1000));
    return pad2(Math.floor(sec / 60)) + ':' + pad2(sec % 60);
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  /* ---------- state ---------- */
  function sessionLeft() { return Math.max(0, cfg.sessionEndAt - now()); }
  function sessionActive() { return sessionLeft() > 0; }
  function unlockWindow() { return cfg.unlockedUntil > now(); }
  function screenState() {
    if (sessionActive()) return 'play';
    if (unlockWindow()) return 'pick';
    return 'lock';
  }

  /* ---------- DOM ---------- */
  var elLock, elPick, elSet, elAsk, elPatSet, elEnd;
  var built = false;
  var settingsOpen = false;
  var endOpen = false;
  var lastPick = DEF_MIN;
  var judge = 'lock';          // 화면 위에 뭐가 떠 있는지: lock | pick | none

  var DOTS4 = '<span></span><span></span><span></span><span></span>';
  function padHtml(attr) {
    var h = '', i;
    for (i = 1; i <= 9; i++) h += '<button type="button" ' + attr + '="' + i + '">' + i + '</button>';
    h += '<button type="button" class="bpg-pad-clear" ' + attr + '="clear" aria-label="입력한 숫자 전체 지우기">전체삭제</button>';
    h += '<button type="button" ' + attr + '="0">0</button>';
    h += '<button type="button" class="bpg-pad-del" ' + attr + '="del" aria-label="한 자리 지우기">⌫</button>';
    return h;
  }
  function patHtml() {
    var d = '', i;
    for (i = 0; i < 9; i++) d += '<div class="bpg-patdot"><span></span></div>';
    return '<div class="bpg-patbox">' +
      '<svg class="bpg-patsvg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="" fill="none" stroke="#ffbf3c" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round" opacity="0.9" vector-effect="non-scaling-stroke"></polyline></svg>' +
      '<div class="bpg-patgrid">' + d + '</div></div>';
  }
  function buildDom() {
    if (built) return;
    built = true;

    /* 1) 부모 잠금 */
    elLock = document.createElement('div');
    elLock.id = 'bpLock';
    elLock.className = 'bpguard';
    elLock.setAttribute('role', 'dialog');
    elLock.setAttribute('aria-modal', 'true');
    elLock.setAttribute('aria-labelledby', 'bpLockTitle');
    elLock.hidden = true;
    elLock.innerHTML =
      '<div class="bpg-card bpg-lock pop">' +
      '<div class="bpg-emoji" aria-hidden="true">🔒</div>' +
      '<h2 id="bpLockTitle">부모 잠금</h2>' +
      '<p class="bpg-sub">부모님이 열어 주시면 놀이를 시작할 수 있어요</p>' +
      '<div class="bpg-tabs" role="tablist" aria-label="잠금 방식">' +
      '<button type="button" role="tab" class="bpg-tab on" data-bpg-tab="pin" aria-selected="true">🔢 비밀번호</button>' +
      '<button type="button" role="tab" class="bpg-tab" data-bpg-tab="pat" aria-selected="false">〰️ 패턴</button>' +
      '</div>' +
      '<div class="bpg-pane" data-bpg-pane="pin">' +
      '<div class="bpg-dots" aria-hidden="true">' + DOTS4 + '</div>' +
      '<div class="bpg-pad">' + padHtml('data-bpg-k') + '</div>' +
      '</div>' +
      '<div class="bpg-pane" data-bpg-pane="pat" hidden>' +
      patHtml() +
      '<p class="bpg-patint">3×3 점을 이어 그려 주세요</p>' +
      '</div>' +
      '<div class="bpg-err" role="status" aria-live="polite"></div>' +
      '</div>';

    /* 2) 시간 고르기 */
    elPick = document.createElement('div');
    elPick.id = 'bpPick';
    elPick.className = 'bpguard';
    elPick.setAttribute('role', 'dialog');
    elPick.setAttribute('aria-modal', 'true');
    elPick.setAttribute('aria-labelledby', 'bpPickTitle');
    elPick.hidden = true;
    var chips = PICK_STEPS.map(function (m) { return '<button type="button" class="bpg-chip" data-bp-min="' + m + '">' + m + '분</button>'; }).join('');
    elPick.innerHTML =
      '<div class="bpg-card bpg-pick pop">' +
      '<button type="button" class="bpg-gear" data-bpg-act="settings" aria-label="부모 설정" title="부모 설정">⚙️</button>' +
      '<div class="bpg-emoji pick" aria-hidden="true">🎮</div>' +
      '<h2 id="bpPickTitle">얼마 동안 놀까요?</h2>' +
      '<p class="bpg-sub" id="bpPickNote">한 번에 <b>30분</b>까지 놀 수 있어요</p>' +
      '<div class="bpg-picknum">' +
      '<button type="button" class="bpg-adj" data-bp-adj="-1" aria-label="1분 줄이기">−1분</button>' +
      '<div class="bpg-val"><b id="bpPickVal">' + DEF_MIN + '</b><span>분</span></div>' +
      '<button type="button" class="bpg-adj" data-bp-adj="1" aria-label="1분 늘리기">+1분</button>' +
      '</div>' +
      '<div class="bpg-chips" role="group" aria-label="시간 빠른 선택">' + chips + '</div>' +
      '<div class="bpg-pickfoot">' +
      '<button type="button" class="bpg-btn big ghost" data-bpg-act="pickcancel">취소</button>' +
      '<button type="button" class="bpg-btn big primary" id="bpPickStart">놀이 시작!</button>' +
      '</div>' +
      '</div>';

    /* 3) 부모 설정 */
    elSet = document.createElement('div');
    elSet.id = 'bpSet';
    elSet.className = 'bpguard bpguard-top';
    elSet.setAttribute('role', 'dialog');
    elSet.setAttribute('aria-modal', 'true');
    elSet.setAttribute('aria-labelledby', 'bpSetTitle');
    elSet.hidden = true;
    elSet.innerHTML =
      '<div class="bpg-card bpg-settings pop">' +
      '<div class="bpg-sethead"><h2 id="bpSetTitle">⚙️ 부모 설정</h2>' +
      '<button type="button" class="bpg-x" data-bpg-act="close" aria-label="부모 설정 닫기">✕</button></div>' +
      '<div class="bpg-srow">' +
      '<div class="bpg-st"><b>🔢 부모 비밀번호</b><span id="bpSetPinState">설정 안 됨</span></div>' +
      '<button type="button" class="bpg-btn" data-bpg-act="editpin">변경</button>' +
      '</div>' +
      '<div class="bpg-srow">' +
      '<div class="bpg-st"><b>〰️ 부모 패턴</b><span id="bpSetPatState">설정 안 됨</span></div>' +
      '<button type="button" class="bpg-btn" data-bpg-act="editpat">변경</button>' +
      '</div>' +
      '<div class="bpg-srow bpg-scol">' +
      '<div class="bpg-st"><b>☁️ 원격 연결 주소</b><span>루틴 확인 앱이 보내는 잠금 해제 신호를 5초마다 확인해요. 주소를 넣으면 엄마 폰에서 잠금을 열 수 있어요.</span></div>' +
      '<div class="bpg-exrow">' +
      '<input type="url" class="bpg-in" id="bpExecIn" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="원격 연결 주소">' +
      '<button type="button" class="bpg-btn go" data-bpg-act="saveexec">저장</button>' +
      '</div>' +
      '<div class="bpg-exstate" id="bpExecState"></div>' +
      '</div>' +
      '<div class="bpg-smsg" id="bpSetMsg" role="status" aria-live="polite"></div>' +
      '<div class="bpg-sfoot">' +
      '<button type="button" class="bpg-btn big" data-bpg-act="locknow">🔒 지금 잠그기</button>' +
      '<button type="button" class="bpg-btn big primary" data-bpg-act="close">완료</button>' +
      '</div>' +
      '</div>';

    /* 4) 비밀번호 입력(변경) */
    elAsk = document.createElement('div');
    elAsk.id = 'bpAsk';
    elAsk.className = 'bpguard bpguard-top';
    elAsk.setAttribute('role', 'dialog');
    elAsk.setAttribute('aria-modal', 'true');
    elAsk.setAttribute('aria-labelledby', 'bpAskTitle');
    elAsk.hidden = true;
    elAsk.innerHTML =
      '<div class="bpg-card bpg-lock pop">' +
      '<div class="bpg-emoji" aria-hidden="true">🔢</div>' +
      '<h2 id="bpAskTitle">새 비밀번호</h2>' +
      '<p class="bpg-sub" id="bpAskSub">4자리 숫자를 눌러 주세요</p>' +
      '<div class="bpg-dots" aria-hidden="true">' + DOTS4 + '</div>' +
      '<div class="bpg-pad">' + padHtml('data-bp-ak') + '</div>' +
      '<div class="bpg-err" id="bpAskErr" role="status" aria-live="polite"></div>' +
      '<button type="button" class="bpg-link" data-bpg-act="askcancel">취소</button>' +
      '</div>';

    /* 5) 패턴 입력(변경) */
    elPatSet = document.createElement('div');
    elPatSet.id = 'bpPatSet';
    elPatSet.className = 'bpguard bpguard-top';
    elPatSet.setAttribute('role', 'dialog');
    elPatSet.setAttribute('aria-modal', 'true');
    elPatSet.setAttribute('aria-labelledby', 'bpPatTitle');
    elPatSet.hidden = true;
    elPatSet.innerHTML =
      '<div class="bpg-card bpg-lock pop">' +
      '<div class="bpg-emoji" aria-hidden="true">〰️</div>' +
      '<h2 id="bpPatTitle">새 패턴</h2>' +
      '<p class="bpg-sub" id="bpPatSub">3×3 점을 4개 이상 이어 그려 주세요</p>' +
      patHtml() +
      '<div class="bpg-err" id="bpPatErr" role="status" aria-live="polite"></div>' +
      '<button type="button" class="bpg-link" data-bpg-act="patcancel">취소</button>' +
      '</div>';

    /* 6) 시간 종료 안내 */
    elEnd = document.createElement('div');
    elEnd.id = 'bpEnd';
    elEnd.className = 'bpguard bpguard-end';
    elEnd.setAttribute('role', 'alertdialog');
    elEnd.setAttribute('aria-modal', 'true');
    elEnd.setAttribute('aria-labelledby', 'bpEndTitle');
    elEnd.hidden = true;
    elEnd.innerHTML =
      '<div class="bpg-card bpg-end pop">' +
      '<div class="bpg-emoji" aria-hidden="true">⏰</div>' +
      '<h2 id="bpEndTitle">놀이 시간이 끝났어요!</h2>' +
      '<p class="bpg-sub">오늘은 여기까지! 더 놀고 싶으면<br>부모님께 다시 열어 달라고 해요 😊</p>' +
      '<button type="button" class="bpg-btn big primary" data-bpg-act="endok">확인</button>' +
      '</div>';

    [elLock, elPick, elSet, elAsk, elPatSet, elEnd].forEach(function (e) { document.body.appendChild(e); });

    bindLock();
    bindPattern($('.bpg-patbox', elLock), function (seq) { tryPatternUnlock(seq); });
    bindPattern($('.bpg-patbox', elPatSet), function (seq) { patSetupStep(seq); });
    bindPick();
    bindSettings();
    bindAsk();
    $('[data-bpg-act="patcancel"]', elPatSet).addEventListener('click', patSetClose);
    $('[data-bpg-act="endok"]', elEnd).addEventListener('click', function () { endHide(); applyScreen(); });
  }

  /* ---------- 부모 잠금: 비밀번호 키패드 ---------- */
  var pinVal = '';
  function dotsPaint(root, n) {
    $$('.bpg-dots span', root).forEach(function (s, i) { s.classList.toggle('on', i < n); });
  }
  function lockErr(msg) { var e = $('.bpg-err', elLock); if (e) e.textContent = msg || ''; }
  function lockShake() { var c = $('.bpg-card', elLock); c.classList.remove('shake'); void c.offsetWidth; c.classList.add('shake'); }
  function resetLock() {
    pinVal = '';
    dotsPaint(elLock, 0);
    lockErr('');
    patReset($('.bpg-patbox', elLock));
    lockTab('pin');
  }
  function lockTab(tab) {
    $$('.bpg-tab', elLock).forEach(function (b) { var on = b.getAttribute('data-bpg-tab') === tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
    $$('.bpg-pane', elLock).forEach(function (p) { p.hidden = p.getAttribute('data-bpg-pane') !== tab; });
    lockErr('');
  }
  function bindLock() {
    $$('.bpg-tab', elLock).forEach(function (b) {
      b.addEventListener('click', function () { lockTab(b.getAttribute('data-bpg-tab')); });
    });
    $$('[data-bpg-k]', elLock).forEach(function (b) {
      b.addEventListener('click', function () { pinKey(b.getAttribute('data-bpg-k')); });
    });
  }
  function pinKey(k) {
    if (k === 'del') pinVal = pinVal.slice(0, -1);
    else if (k === 'clear') pinVal = '';
    else if (pinVal.length < 4) pinVal += k;
    else return;
    dotsPaint(elLock, pinVal.length);
    lockErr('');
    if (pinVal.length === 4) {
      var v = pinVal;
      if ((cfg.pin && pinHash(v) === cfg.pin) || v === EMERGENCY) {
        pinVal = ''; dotsPaint(elLock, 0);
        openUnlock(false);
      } else {
        lockErr('비밀번호가 맞지 않아요');
        lockShake();
        setTimeout(function () { pinVal = ''; dotsPaint(elLock, 0); }, 320);
      }
    }
  }
  function tryPatternUnlock(seq) {
    if (seq.length < 4) { lockErr('점 4개 이상을 이어 그려 주세요'); patFail($('.bpg-patbox', elLock)); return; }
    if (cfg.pat && patHash(seq) === cfg.pat) { lockErr(''); patReset($('.bpg-patbox', elLock)); openUnlock(false); return; }
    lockErr('패턴이 맞지 않아요');
    lockShake();
    patFail($('.bpg-patbox', elLock));
  }

  /* ---------- 3×3 패턴 ---------- */
  function patReset(box) {
    if (!box) return;
    box._seq = [];
    box._drawing = false;
    box.classList.remove('bad', 'ok');
    $$('.bpg-patdot', box).forEach(function (d) { d.classList.remove('on'); });
    var pl = $('.bpg-patsvg polyline', box); if (pl) pl.setAttribute('points', '');
  }
  function patFail(box) {
    if (!box) return;
    box.classList.add('bad');
    setTimeout(function () { patReset(box); }, 420);
  }
  function bindPattern(box, onDone) {
    if (!box) return;
    box._seq = [];
    var dots = $$('.bpg-patdot', box);
    var line = $('.bpg-patsvg polyline', box);
    function center(i) {
      var r = box.getBoundingClientRect();
      return { x: (i % 3 + 0.5) * r.width / 3, y: (Math.floor(i / 3) + 0.5) * r.height / 3 };
    }
    function idxAt(x, y) {
      var r = box.getBoundingClientRect();
      var col = Math.floor((x - r.left) / (r.width / 3));
      var row = Math.floor((y - r.top) / (r.height / 3));
      if (col < 0 || col > 2 || row < 0 || row > 2) return -1;
      return row * 3 + col;
    }
    function paint() {
      var seq = box._seq;
      dots.forEach(function (d, i) { d.classList.toggle('on', seq.indexOf(i) >= 0); });
      line.setAttribute('points', seq.map(function (i) { var c = center(i); return c.x.toFixed(1) + ',' + c.y.toFixed(1); }).join(' '));
    }
    function add(x, y) {
      var seq = box._seq;
      var idx = idxAt(x, y);
      if (idx < 0) return;
      if (seq.length && seq[seq.length - 1] === idx) return;
      if (seq.indexOf(idx) >= 0) return;
      /* 빠르게 지나간 점이 있으면 사이의 점도 잇는다(같은 줄·대각선) */
      if (seq.length) {
        var last = seq[seq.length - 1];
        var lr = Math.floor(last / 3), lc = last % 3, nr = Math.floor(idx / 3), nc = idx % 3;
        var dr = nr - lr, dc = nc - lc;
        if ((dr === 0 && Math.abs(dc) === 2) || (dc === 0 && Math.abs(dr) === 2) || (Math.abs(dr) === 2 && Math.abs(dc) === 2)) {
          var mid = ((lr + nr) / 2) * 3 + ((lc + nc) / 2);
          if (seq.indexOf(mid) < 0) seq.push(mid);
        }
      }
      seq.push(idx);
      paint();
    }
    box.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      box.classList.remove('bad', 'ok');
      box._seq = [];
      box._drawing = true;
      try { box.setPointerCapture(e.pointerId); } catch (er) { }
      add(e.clientX, e.clientY);
    });
    box.addEventListener('pointermove', function (e) {
      if (!box._drawing) return;
      e.preventDefault();
      add(e.clientX, e.clientY);
    });
    function up(e) {
      if (!box._drawing) return;
      box._drawing = false;
      var seq = box._seq.slice();
      if (!seq.length) return;
      onDone(seq);
      if (box.classList.contains('ok')) setTimeout(function () { patReset(box); }, 320);
    }
    box.addEventListener('pointerup', up);
    box.addEventListener('pointercancel', function () { box._drawing = false; patReset(box); });
  }

  /* ---------- 시간 고르기 ---------- */
  var pickMin = DEF_MIN;
  function setPick(min) {
    pickMin = Math.max(MIN_MIN, Math.min(MAX_MIN, Math.round(Number(min) || DEF_MIN)));
    lastPick = pickMin;
    var v = $('#bpPickVal', elPick); if (v) v.textContent = pickMin;
    $$('.bpg-chip', elPick).forEach(function (c) { var on = +c.getAttribute('data-bp-min') === pickMin; c.classList.toggle('on', on); c.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    var minus = $('[data-bp-adj="-1"]', elPick), plus = $('[data-bp-adj="1"]', elPick);
    if (minus) minus.disabled = pickMin <= MIN_MIN;
    if (plus) plus.disabled = pickMin >= MAX_MIN;
  }
  function pickNote(txt) {
    var n = $('#bpPickNote', elPick); if (!n) return;
    n.innerHTML = txt || ('한 번에 <b>' + MAX_MIN + '분</b>까지 놀 수 있어요');
  }
  function bindPick() {
    $$('.bpg-chip', elPick).forEach(function (c) {
      c.addEventListener('click', function () { setPick(+c.getAttribute('data-bp-min')); });
    });
    $$('[data-bp-adj]', elPick).forEach(function (b) {
      b.addEventListener('click', function () { setPick(pickMin + (+b.getAttribute('data-bp-adj'))); });
    });
    $('#bpPickStart', elPick).addEventListener('click', function () { startSession(pickMin); });
    $('[data-bpg-act="pickcancel"]', elPick).addEventListener('click', function () { lockNow(''); });
    $('[data-bpg-act="settings"]', elPick).addEventListener('click', function () { openSettings(); });
  }

  /* ---------- 전환 ---------- */
  function openUnlock(remote) {
    cfg.unlockedUntil = now() + UNLOCK_MS;
    save();
    endHide();
    settingsClose();
    if (remote) pickNote('부모님이 열어 주셨어요! ⏳ <b>30분</b>까지 놀 수 있어요');
    else pickNote('');
    setPick(lastPick);
    applyScreen();
  }
  function startSession(min) {
    min = Math.max(MIN_MIN, Math.min(MAX_MIN, Math.round(Number(min) || DEF_MIN)));
    cfg.sessionMin = min;
    cfg.sessionTotal = min * 60000;
    cfg.sessionEndAt = now() + cfg.sessionTotal;
    cfg.unlockedUntil = 0;
    save();
    settingsClose();
    applyScreen();
    injectChip();
    try { if (window.BP && BP.restStartNow) BP.restStartNow(); } catch (e) { }
  }
  function endSession() {
    cfg.sessionEndAt = 0; cfg.sessionTotal = 0; cfg.unlockedUntil = 0;
    save();
    try { if (window.BP && BP.restStopNow) BP.restStopNow(); } catch (e) { }
    forceHome();
    removeChips();
    endOpen = true;
    applyScreen();
    elEnd.hidden = false;
    var ok = $('[data-bpg-act="endok"]', elEnd);
    try { ok.focus({ preventScroll: true }); } catch (e) { }
  }
  function endHide() { endOpen = false; if (elEnd) elEnd.hidden = true; }
  function lockNow(msg) {
    cfg.unlockedUntil = 0; cfg.sessionEndAt = 0; cfg.sessionTotal = 0;
    save();
    settingsClose();
    endHide();
    removeChips();
    applyScreen();
    if (msg) lockErr(msg);
  }

  /* ---------- 화면 맞추기 ---------- */
  function currentRoute() {
    var h = (location.hash || '').replace(/^#\/?/, '');
    return h.split('/')[0] || '';
  }
  function forceHome() {
    if (!currentRoute()) return;
    if (window.BP && BP.forceHome) BP.forceHome(); else location.hash = '#/';
  }
  function applyScreen() {
    if (!built) return;
    var st = screenState();
    var showLock = (st === 'lock');
    var showPick = (st === 'pick') && !settingsOpen;
    var html = document.documentElement;
    html.classList.toggle('bp-guard-lock', showLock);
    html.classList.toggle('bp-guard-pick', st === 'pick');
    html.classList.toggle('bp-guard-play', st === 'play');
    if (st === 'lock') {
      if (judge !== 'lock') resetLock();
      elLock.hidden = false;
    } else {
      elLock.hidden = true;
    }
    elPick.hidden = !showPick;
    if (st !== 'pick') settingsClose();
    /* 잠금·시간 고르기 중에는 게임 라우트를 홈으로 되돌리고 앱 조작을 막는다 */
    var app = document.getElementById('app');
    if (app) {
      if (st === 'play') app.removeAttribute('inert');
      else app.setAttribute('inert', '');
    }
    if (st !== 'play' && currentRoute()) forceHome();
    judge = st;
    if (st === 'play') injectChip(); else updateChip();
  }

  /* ---------- 상단 남은 시간 ⏳ MM:SS ---------- */
  function updateChip() {
    var act = sessionActive();
    $$('.bp-sess').forEach(function (el) {
      if (!act) { el.remove(); return; }
      var left = sessionLeft();
      var b = $('[data-bp-sess-t]', el);
      if (b) b.textContent = clockText(left);
      el.classList.toggle('low', left <= 60000);
    });
  }
  function removeChips() { $$('.bp-sess').forEach(function (el) { el.remove(); }); }
  function injectChip() {
    if (!sessionActive()) { removeChips(); return; }
    var homeTop = document.querySelector('#app .home-top');
    var bar = homeTop ? null : document.querySelector('#app .bar');
    var host = homeTop || bar;
    if (!host) return;
    var el = $('.bp-sess');
    if (!el || el.parentNode !== host) {
      if (el) el.remove();
      el = document.createElement('div');
      el.className = 'bp-sess';
      el.setAttribute('role', 'timer');
      el.setAttribute('aria-label', '남은 놀이 시간');
      el.innerHTML = '<span class="bp-sess-ic" aria-hidden="true">⏳</span><b data-bp-sess-t>--:--</b>';
      if (bar) bar.insertBefore(el, bar.firstChild); else host.appendChild(el);
    }
    updateChip();
  }

  /* ---------- 부모 설정 ---------- */
  function openSettings() {
    settingsOpen = true;
    elPick.hidden = true;
    elSet.hidden = false;
    $('.bpg-smsg', elSet).textContent = '';
    var pin = $('#bpSetPinState', elSet); if (pin) pin.textContent = cfg.pin ? '설정됨 · 4자리' : '설정 안 됨';
    var pat = $('#bpSetPatState', elSet); if (pat) pat.textContent = cfg.pat ? '설정됨' : '설정 안 됨';
    var inp = $('#bpExecIn', elSet); if (inp) inp.value = cfg.execUrl || '';
    execState();
  }
  function settingsClose() {
    if (!settingsOpen) return;
    settingsOpen = false;
    if (elSet) elSet.hidden = true;
    if (elAsk) elAsk.hidden = true;
    if (elPatSet) elPatSet.hidden = true;
  }
  function setMsg(el, txt) { if (el) el.textContent = txt || ''; }
  function execState(txt) {
    var s = $('#bpExecState', elSet); if (!s) return;
    s.textContent = txt || (cfg.execUrl ? '연결됨 · 원격 잠금 해제 신호를 5초마다 확인해요' : '아직 연결 전이에요');
    s.setAttribute('data-k', cfg.execUrl ? 'ok' : '');
  }
  function bindSettings() {
    $$('[data-bpg-act]', elSet).forEach(function (b) {
      b.addEventListener('click', function () { settingsAct(b.getAttribute('data-bpg-act')); });
    });
    var inp = $('#bpExecIn', elSet);
    if (inp) inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); settingsAct('saveexec'); } });
  }
  function settingsAct(act) {
    if (act === 'close') { settingsClose(); setMsg($('#bpSetMsg', elSet), ''); applyScreen(); injectChip(); return; }
    if (act === 'locknow') { lockNow(''); return; }
    if (act === 'editpin') { openAsk(); return; }
    if (act === 'editpat') { openPatSet(); return; }
    if (act === 'saveexec') {
      var inp = $('#bpExecIn', elSet);
      var u = String((inp && inp.value) || '').trim();
      if (!u) { cfg.execUrl = ''; save(); execState('주소를 비웠어요 · 원격 잠금 해제를 멈춰요'); setMsg($('#bpSetMsg', elSet), ''); return; }
      if (!validExec(u)) { execState('https://script.google.com/… 주소를 넣어 주세요'); var s = $('#bpExecState', elSet); if (s) s.setAttribute('data-k', 'err'); return; }
      cfg.execUrl = u; save(); if (inp) inp.value = u;
      execState('저장했어요 · 원격 잠금 해제 신호를 5초마다 확인해요');
      setMsg($('#bpSetMsg', elSet), '');
      lastPoll = 0;
      pollRemote(true);
      return;
    }
  }

  /* ---------- 비밀번호 변경 ---------- */
  var askVal = '', askStep = 1, askFirst = '';
  function openAsk() {
    askVal = ''; askStep = 1; askFirst = '';
    elSet.hidden = true;
    elAsk.hidden = false;
    $('#bpAskTitle', elAsk).textContent = '새 비밀번호';
    $('#bpAskSub', elAsk).textContent = '4자리 숫자를 눌러 주세요';
    dotsPaint(elAsk, 0);
    setMsg($('#bpAskErr', elAsk), '');
  }
  function askClose() { elAsk.hidden = true; elSet.hidden = !settingsOpen; }
  function bindAsk() {
    $$('[data-bp-ak]', elAsk).forEach(function (b) {
      b.addEventListener('click', function () { askKey(b.getAttribute('data-bp-ak')); });
    });
    $('[data-bpg-act="askcancel"]', elAsk).addEventListener('click', askClose);
  }
  function askKey(k) {
    if (k === 'del') askVal = askVal.slice(0, -1);
    else if (k === 'clear') askVal = '';
    else if (askVal.length < 4) askVal += k;
    else return;
    dotsPaint(elAsk, askVal.length);
    setMsg($('#bpAskErr', elAsk), '');
    if (askVal.length !== 4) return;
    var v = askVal;
    askVal = ''; dotsPaint(elAsk, 0);
    if (askStep === 1) {
      askFirst = v; askStep = 2;
      $('#bpAskSub', elAsk).textContent = '확인을 위해 한 번 더 눌러 주세요';
      return;
    }
    if (v !== askFirst) {
      askStep = 1; askFirst = '';
      $('#bpAskSub', elAsk).textContent = '4자리 숫자를 눌러 주세요';
      setMsg($('#bpAskErr', elAsk), '두 번이 달라요 — 처음부터 다시 눌러 주세요');
      return;
    }
    cfg.pin = pinHash(v); save();
    var pin = $('#bpSetPinState', elSet); if (pin) pin.textContent = '설정됨 · 4자리';
    askClose();
    setMsg($('#bpSetMsg', elSet), '비밀번호를 바꿨어요');
  }

  /* ---------- 패턴 변경 ---------- */
  var patStep = 1, patFirst = null;
  function openPatSet() {
    patStep = 1; patFirst = null;
    elSet.hidden = true;
    elPatSet.hidden = false;
    $('#bpPatSub', elPatSet).textContent = '3×3 점을 4개 이상 이어 그려 주세요';
    setMsg($('#bpPatErr', elPatSet), '');
    patReset($('.bpg-patbox', elPatSet));
  }
  function patSetClose() { elPatSet.hidden = true; elSet.hidden = !settingsOpen; }
  function patSetupStep(seq) {
    var box = $('.bpg-patbox', elPatSet);
    var err = $('#bpPatErr', elPatSet);
    if (seq.length < 4) { setMsg(err, '점 4개 이상을 이어 그려 주세요'); patFail(box); return; }
    if (patStep === 1) {
      patFirst = seq.slice(); patStep = 2;
      $('#bpPatSub', elPatSet).textContent = '확인을 위해 한 번 더 그려 주세요';
      setMsg(err, '');
      box.classList.add('ok');
      return;
    }
    if (seq.join('-') !== patFirst.join('-')) {
      patStep = 1; patFirst = null;
      $('#bpPatSub', elPatSet).textContent = '3×3 점을 4개 이상 이어 그려 주세요';
      setMsg(err, '두 패턴이 달라요 — 처음부터 다시 그려 주세요');
      patFail(box);
      return;
    }
    cfg.pat = patHash(seq); save();
    box.classList.add('ok');
    var pat = $('#bpSetPatState', elSet); if (pat) pat.textContent = '설정됨';
    setTimeout(function () { patSetClose(); setMsg($('#bpSetMsg', elSet), '패턴을 바꿨어요'); }, 260);
  }
  /* ---------- 원격 잠금 해제 (routine-check → 드라이브 신호) ---------- */
  var pollBusy = false, lastPoll = 0;
  function endpoint(params) {
    var base = cfg.execUrl;
    var q = Object.keys(params).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]); }).join('&');
    return base + (base.indexOf('?') >= 0 ? '&' : '?') + q;
  }
  var cbSeq = 0;
  function jsonp(params, done) {
    if (!cfg.execUrl) { done(false, null, 'off'); return; }
    var cb = '__bpGuardCb' + (++cbSeq);
    var s = document.createElement('script'), timer = null, closed = false;
    function finish(ok, res, err) {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      try { delete window[cb]; } catch (e) { window[cb] = undefined; }
      if (s.parentNode) s.parentNode.removeChild(s);
      done(ok, res, err);
    }
    window[cb] = function (res) { finish(true, res); };
    var p = { callback: cb, _: now() };
    for (var k in params) if (Object.prototype.hasOwnProperty.call(params, k)) p[k] = params[k];
    s.src = endpoint(p);
    s.async = true;
    s.onerror = function () { finish(false, null, 'net'); };
    timer = setTimeout(function () { finish(false, null, 'timeout'); }, JSONP_TIMEOUT);
    document.head.appendChild(s);
  }
  function postSave(day, bodyObj) {
    if (!cfg.execUrl) return;
    try {
      var url = endpoint({ action: 'backupSave', day: day, _: now() });
      fetch(url, {
        method: 'POST', mode: 'no-cors', cache: 'no-store', keepalive: true,
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(bodyObj)
      }).catch(function () { });
    } catch (e) { }
  }
  function pollRemote(force) {
    if (!cfg.execUrl || pollBusy) return;
    var t = now();
    if (!force && t - lastPoll < POLL_MS - POLL_TOL) return;
    lastPoll = t;
    pollBusy = true;
    jsonp({ action: 'backupGet', day: SIGNAL_DAY }, function (ok, res) {
      pollBusy = false;
      if (!ok || !res || res.ok === false) return;
      var data = res.data || {};
      var st = (data.state && typeof data.state === 'object') ? data.state : null;
      if (!st || !st.ctl || !Array.isArray(st.ctl.cmds)) return;
      handleRemoteCmds(st.ctl.cmds);
    });
  }
  function handleRemoteCmds(cmds) {
    var got = [], wantUnlock = false;
    cmds.forEach(function (c) {
      if (!c || c.kind !== 'brain_unlock' || typeof c.id !== 'string' || !c.id) return;
      var id = String(c.id);
      if (cfg.seen.indexOf(id) >= 0) return;       // 같은 id 는 한 번만
      cfg.seen.push(id);
      got.push(id);
      if (String(c.targetDate || '') !== todayISO()) return;   // 날짜가 지난 명령은 버린다
      if (!sessionActive()) wantUnlock = true;                 // 노는 중이면 세션은 그대로 두고 확인만
    });
    if (!got.length) return;
    if (cfg.seen.length > SEEN_MAX) cfg.seen = cfg.seen.slice(-SEEN_MAX);
    if (wantUnlock) {
      cfg.unlockedUntil = now() + UNLOCK_MS;
      save();
      endHide();
      settingsClose();
      pickNote('부모님이 열어 주셨어요! ⏳ <b>30분</b>까지 놀 수 있어요');
      setPick(lastPick);
      applyScreen();
    } else {
      save();
    }
    ackRemote(got);
  }
  function ackRemote(ids) {
    if (!cfg.execUrl || !ids || !ids.length) return;
    jsonp({ action: 'backupGet', day: ACK_DAY }, function (ok, res) {
      var prevSt = null;
      if (ok && res && res.ok !== false) {
        var d = res.data || {};
        if (d.state && typeof d.state === 'object') prevSt = d.state;
      }
      var prev = (prevSt && Array.isArray(prevSt.ctl)) ? prevSt.ctl.map(String) : [];
      ids.forEach(function (id) { if (prev.indexOf(String(id)) < 0) prev.push(String(id)); });
      var st = {
        ack: (prevSt && Array.isArray(prevSt.ack)) ? prevSt.ack : [],
        ctl: prev.slice(-80),
        at: new Date().toISOString()
      };
      if (prevSt && prevSt.totals) st.totals = prevSt.totals;
      postSave(ACK_DAY, { app: 'braingame-ack', version: 1, savedAt: new Date().toISOString(), state: st });
    });
  }

  /* ---------- ?exec=… 주소로 연결 주소 자동 저장 ---------- */
  function takeExecParam() {
    try {
      if (typeof URLSearchParams === 'undefined') return;
      var sp = new URLSearchParams(location.search);
      var u = sp.get('exec') || sp.get('execUrl');
      if (!u) return;
      u = String(u).trim();
      if (!validExec(u)) return;
      cfg.execUrl = u; save();
      sp.delete('exec'); sp.delete('execUrl');
      var q = sp.toString();
      try { history.replaceState(null, '', location.pathname + (q ? '?' + q : '') + location.hash); } catch (e) { }
    } catch (e) { }
  }

  /* ---------- 시계 ---------- */
  function tick() {
    if (!built) return;
    if (cfg.sessionEndAt && sessionLeft() <= 0) { endSession(); return; }   // 놀이 시간 0초 → 게임 중단 · 종료 안내 · 잠금
    var st = screenState();
    if (st === 'play') {
      updateChip();
      if (judge !== 'play') applyScreen();
      else if (!document.querySelector('.bp-sess')) injectChip();
    } else if (st === 'pick') {
      if (judge !== 'pick') applyScreen();
    } else {
      if (judge !== 'lock' || elLock.hidden) applyScreen();
    }
  }

  /* ---------- core.js 와 연결 ---------- */
  window.BPGuard = {
    allowRoute: function (route) {
      /* 게임 라우트는 놀이 세션이 살아 있을 때만 연다 */
      return sessionActive();
    },
    onScreen: function () {
      if (screenState() === 'play') injectChip(); else updateChip();
      if (screenState() !== 'play' && currentRoute()) forceHome();
    },
    isPlaying: function () { return sessionActive(); },
    state: function () {
      return {
        screen: screenState(), left: sessionLeft(), unlockedUntil: cfg.unlockedUntil, sessionEndAt: cfg.sessionEndAt,
        sessionMin: cfg.sessionMin, hasPin: !!cfg.pin, hasPat: !!cfg.pat, execUrl: cfg.execUrl, seen: cfg.seen.slice()
      };
    },
    _pollNow: function () { pollRemote(true); }
  };

  /* ---------- boot ---------- */
  function init() {
    takeExecParam();
    /* 오래 남은 상태 정리 */
    if (cfg.sessionEndAt && cfg.sessionEndAt <= now()) { cfg.sessionEndAt = 0; cfg.sessionTotal = 0; cfg.sessionMin = 0; save(); }
    if (cfg.unlockedUntil && cfg.unlockedUntil <= now()) { cfg.unlockedUntil = 0; save(); }
    buildDom();
    applyScreen();
    tick();
    setInterval(tick, 250);
    setInterval(function () { pollRemote(false); }, POLL_MS);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) { tick(); pollRemote(true); } });
    window.addEventListener('online', function () { pollRemote(true); });
    window.addEventListener('focus', function () { pollRemote(true); });
    window.addEventListener('hashchange', function () {
      if (screenState() !== 'play') { if (currentRoute()) forceHome(); }
      else setTimeout(function () { try { injectChip(); } catch (e) { } }, 0);
    });
    pollRemote(true);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
