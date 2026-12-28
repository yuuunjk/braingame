/* =========================================================
   두뇌 팡팡 놀이터 — 부모 잠금 · 1회 시간 설정 · 원격 잠금 해제 (guard.js)
   ---------------------------------------------------------
   · 앱에 들어오면 활성 놀이 세션(남은 시간 > 0)이나 부모 잠금 해제 창(10분)이 없으면
     부모 잠금 화면이 앱 전체를 덮는다. 세션은 localStorage(bp_guard_v1)에 남아 새로고침해도 이어진다.
   · 잠금은 4자리 비밀번호(점 마스킹 · 눌러도 숫자가 강조되지 않는 스텔스 키패드) 또는 3×3 패턴으로 푼다.
     잠금 화면은 2안 「우드·크림 2단 스튜디오」 — 왼쪽 웰컴 패널 + 오른쪽 우드 프레임 크림 키패드
     (태블릿 가로 2단 한 화면 · 세로/폰 스택형, 스타일은 css/style.css 의 #bpLock .bpl-*).
     패턴 선은 viewBox(0 0 100 100) 좌표로 그려 박스 크기와 무관하게 점 가운데를 잇는다.
     비상 번호는 내부에서만 통과하며 화면·안내 문구·placeholder 어디에도 쓰지 않는다.
   · 풀리면 바로 게임 목록이 아니라 '이번 회차 시간(1~30분)' 화면 → [놀이 시작!] → 상단 ⏳ MM:SS.
     0초가 되면 진행 중인 게임을 멈추고 종료 안내 → 다시 부모 잠금.
   · 원격 잠금/해제·시간 연장: routine-check 가 드라이브 신호 파일(2099-12-31) state.ctl.cmds 에 남기는
     { id, ts, at, targetDate, kind:'brain_unlock' | 'brain_lock' | 'brain_extend', minutes? } 를 5초마다
     (잠금 화면·백그라운드에서도) 읽어 잠금을 바로 풀거나 잠그거나 오늘 허용 시간을 늘린다(새로고침 없이 화면 전환).
     같은 id 는 한 번만 적용하고, 확인 파일(2099-12-30)의 ctl 배열에 id 를 적는다. 화면 복귀(visibilitychange · focus)
     와 online 이벤트에서는 즉시 한 번 더 확인한다.
     brain_lock — 놀이 세션·시간 고르기 창·원격 해제 시간을 비우고 열려 있던 게임을 닫아 잠금 게이트를 바로 덮는다.
     brain_extend — 오늘 허용 시간(기본 30분 + extraMin)에 minutes 를 더한다. 잠겨 있었어도 시간 고르기 창을 열어 준다.
   · 오늘 사용 시간(날짜별): 기본 허용 30분 + 부모 연장분(extraMin). 놀이 세션 중 tick 이 실제 사용 시간을
     dayUsedMs 에 쌓고, 0 이 되면 종료 안내 → 잠금. 날이 바뀌면(dayKey) 사용 시간·연장분을 0 으로 되돌린다.
     오늘 사용량({ day, todayUsedMin, todayLimitMin, extraMin, remainingMin, playing, ... })은 확인 파일(2099-12-30)의
     state.bg 에 적어 루틴체크가 읽는다 — 놀이 중 10초마다 · 상태가 바뀔 때마다 · 명령 확인(ack)과 한 번에 쓴다.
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
  var BASE_DAY_MIN = 30;               // 오늘 기본 허용 시간(분) — 부모 연장분(extraMin)이 더해진다
  var MAX_EXTRA_MIN = 120;             // 부모 원격 연장 합계 상한(분)
  var EMERGENCY = '1004';              // 내부 전용 — 절대 화면·문구에 쓰지 않는다

  /* ---------- storage ---------- */
  function blank() {
    return { v: 1, pin: '', pat: '', execUrl: '', unlockedUntil: 0, sessionEndAt: 0, sessionTotal: 0, sessionMin: 0, seen: [], dayKey: '', dayUsedMs: 0, extraMin: 0 };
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
        c.dayKey = typeof o.dayKey === 'string' ? o.dayKey : '';
        c.dayUsedMs = Math.max(0, Number(o.dayUsedMs) || 0);
        c.extraMin = Math.max(0, Math.min(MAX_EXTRA_MIN, Math.trunc(Number(o.extraMin) || 0)));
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
  function dayLimitMin() { return BASE_DAY_MIN + (Number(cfg.extraMin) || 0); }
  function dayLimitMs() { return dayLimitMin() * 60000; }
  /* 날짜가 바뀌면 오늘 사용 시간·연장분을 0 으로 되돌린다 */
  function rollDay() {
    var t = todayISO();
    if (cfg.dayKey !== t) {
      cfg.dayKey = t; cfg.dayUsedMs = 0; cfg.extraMin = 0;
      save();
      return true;
    }
    return false;
  }
  function dayRemainingMs() { return Math.max(0, dayLimitMs() - cfg.dayUsedMs); }
  function dayUsedMin() { return Math.floor(Math.min(dayLimitMs(), Math.max(0, cfg.dayUsedMs)) / 60000); }
  function dayRemainingMin() { return Math.max(0, dayLimitMin() - dayUsedMin()); }
  function pickMaxMin() { return Math.max(0, Math.min(MAX_MIN, Math.floor(dayRemainingMs() / 60000))); }
  function dayExhausted() { return dayRemainingMs() <= 0; }
  function sessionLeft() { return Math.max(0, cfg.sessionEndAt - now()); }
  function sessionActive() { return sessionLeft() > 0; }
  function unlockWindow() { return cfg.unlockedUntil > now(); }
  function screenState() {
    if (sessionActive()) return 'play';
    if (dayExhausted()) return 'lock';       // 오늘 허용 시간을 다 썼어요 — 부모 연장을 기다린다
    if (unlockWindow()) return 'pick';
    return 'lock';
  }

  /* ---------- DOM ---------- */
  var elLock, elPick, elSet, elAsk, elPatSet, elEnd;
  var lockDef = null;          // 잠금 화면 기본 문구(오늘 다 썼을 때 바꿔 끼우려고 기억)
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
    elLock.className = 'bpguard bpguard-scene';
    elLock.setAttribute('role', 'dialog');
    elLock.setAttribute('aria-modal', 'true');
    elLock.setAttribute('aria-labelledby', 'bplLockTitle');
    elLock.hidden = true;
    elLock.innerHTML =
      '<div class="bpl-scene">' +
      '<section class="bpl-welcome" aria-label="두뇌 팡팡 놀이터">' +
      '<div class="bpl-brand">' +
      '<div class="bpl-logo" aria-hidden="true">' +
      '<svg viewBox="0 0 40 40">' +
      '<rect x="4" y="4" width="15" height="15" rx="4.5" fill="#ffd166"/>' +
      '<rect x="21" y="4" width="15" height="15" rx="4.5" fill="#ff9a86"/>' +
      '<rect x="4" y="21" width="15" height="15" rx="4.5" fill="#9ed9e8"/>' +
      '<rect x="21" y="21" width="15" height="15" rx="4.5" fill="#a8dc8a"/>' +
      '<circle cx="11.5" cy="11.5" r="2.6" fill="#fff"/>' +
      '<path d="M22.5 11.5 l1.5 -3.4 1.5 3.4 3.4 1.5 -3.4 1.5 -1.5 3.4 -1.5 -3.4 -3.4 -1.5z" fill="#fff" transform="translate(0 -1)"/>' +
      '<path d="M5 28.5 h13 M11.5 22 v13" stroke="#fff" stroke-width="2.6" stroke-linecap="round" opacity=".9"/>' +
      '<circle cx="28.5" cy="28.5" r="4.6" fill="#fff"/>' +
      '</svg>' +
      '</div>' +
      '<h1>두뇌 팡팡 놀이터 <i class="d1"></i><i class="d2"></i><i class="d3"></i></h1>' +
      '</div>' +
      '<svg class="bpl-art" viewBox="0 0 640 440" aria-hidden="true">' +
      '<defs>' +
      '<linearGradient id="wWood" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#e0ac72"/><stop offset=".55" stop-color="#d49c60"/><stop offset="1" stop-color="#c68a4f"/>' +
      '</linearGradient>' +
      '<linearGradient id="wBoardWood" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0" stop-color="#f7ddb0"/><stop offset="1" stop-color="#ecc58b"/>' +
      '</linearGradient>' +
      '<linearGradient id="wDice" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#fff1df"/>' +
      '</linearGradient>' +
      '<radialGradient id="wStoneB" cx=".35" cy=".3" r=".8">' +
      '<stop offset="0" stop-color="#7b868b"/><stop offset=".45" stop-color="#343c42"/><stop offset="1" stop-color="#1d2328"/>' +
      '</radialGradient>' +
      '<radialGradient id="wStoneW" cx=".35" cy=".3" r=".8">' +
      '<stop offset="0" stop-color="#ffffff"/><stop offset=".65" stop-color="#f3f5f2"/><stop offset="1" stop-color="#d3d9d3"/>' +
      '</radialGradient>' +
      '<linearGradient id="wMug" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#fffaf0"/><stop offset="1" stop-color="#f7e6cd"/>' +
      '</linearGradient>' +
      '<g id="wSpark"><path d="M0 -11 Q1.4 -1.4 11 0 Q1.4 1.4 0 11 Q-1.4 1.4 -11 0 Q-1.4 -1.4 0 -11 Z"/></g>' +
      '<g id="wPuz"><path d="M20 20 H45 C45 8 58 8 58 20 H80 V42 C92 42 92 55 80 55 V80 H58 C58 68 45 68 45 80 H20 V55 C8 55 8 42 20 42 Z"/></g>' +
      '<g id="wMeeple">' +
      '<circle cy="-56" r="15"/>' +
      '<path d="M-11 -43 L-30 -33 Q-36 -29 -34 -23 L-30 -15 Q-28 -10 -22 -12 L-10 -18 L-14 8 L-22 30 Q-24 36 -18 36 L-8 36 Q-4 36 -3 32 L0 14 L3 32 Q4 36 8 36 L18 36 Q24 36 22 30 L14 8 L10 -18 L22 -12 Q28 -10 30 -15 L34 -23 Q36 -29 30 -33 L11 -43 Z"/>' +
      '</g>' +
      '</defs>' +
      '<path d="M52 260 C34 128 168 26 328 30 C486 34 612 122 592 264 C576 372 476 426 326 426 C176 426 68 364 52 260 Z" fill="#fbe8cc"/>' +
      '<path d="M96 250 C84 152 190 68 322 70 C452 72 560 144 548 256 C536 344 452 386 326 388 C198 390 108 340 96 250 Z" fill="#fdf1de" opacity=".8"/>' +
      '<g fill="#fff" opacity=".75">' +
      '<circle cx="122" cy="122" r="5"/><circle cx="152" cy="90" r="3.5"/><circle cx="92" cy="170" r="3.5"/>' +
      '<circle cx="534" cy="98" r="5"/><circle cx="566" cy="142" r="3.5"/><circle cx="300" cy="48" r="3.5"/>' +
      '</g>' +
      '<g transform="translate(552 176)">' +
      '<path d="M-8 -66 C -17 -78 -1 -86 -9 -100" fill="none" stroke="#d9b187" stroke-width="4.5" stroke-linecap="round" opacity=".85"/>' +
      '<path d="M11 -62 C 2 -74 18 -82 10 -94" fill="none" stroke="#d9b187" stroke-width="4.5" stroke-linecap="round" opacity=".7"/>' +
      '<path d="M28 -8 C 54 -8 54 24 28 24" fill="none" stroke="#e6c8a2" stroke-width="10" stroke-linecap="round"/>' +
      '<rect x="-32" y="-34" width="64" height="70" rx="17" fill="url(#wMug)" stroke="#e4c8a4" stroke-width="3"/>' +
      '<ellipse cx="0" cy="-27" rx="24" ry="6.5" fill="#8d5b3a"/>' +
      '<ellipse cx="0" cy="-27" rx="17" ry="4" fill="#a56c46"/>' +
      '<path d="M0 14 C-10 7 -13 1 -13 -4 A6 6 0 0 1 0 -7 A6 6 0 0 1 13 -4 C13 1 10 7 0 14 Z" fill="#f29a7e" transform="translate(0 4)"/>' +
      '</g>' +
      '<ellipse cx="320" cy="420" rx="262" ry="13" fill="#8a5a2c" opacity=".14"/>' +
      '<rect x="42" y="274" width="556" height="124" rx="34" fill="url(#wWood)"/>' +
      '<rect x="56" y="282" width="528" height="9" rx="4.5" fill="#fff" opacity=".22"/>' +
      '<g fill="none" stroke="#ad7440" stroke-width="2.4" stroke-linecap="round" opacity=".36">' +
      '<path d="M74 336 C 160 324 238 346 326 336 S 500 326 572 340"/>' +
      '<path d="M96 364 C 180 354 250 372 340 362 S 498 354 548 366"/>' +
      '<path d="M182 308 C 222 302 262 308 294 304"/>' +
      '</g>' +
      '<rect x="52" y="386" width="536" height="26" rx="13" fill="#a96e3c"/>' +
      '<g transform="translate(190 256) rotate(-6)">' +
      '<ellipse cx="4" cy="88" rx="106" ry="10" fill="#7a4a20" opacity=".16"/>' +
      '<rect x="-107" y="-68" width="214" height="150" rx="24" fill="#e5c497"/>' +
      '<rect x="-107" y="-76" width="214" height="150" rx="24" fill="#fff8ea" stroke="#ecd4b0" stroke-width="3"/>' +
      '<g>' +
      '<rect x="-90" y="-60" width="38" height="32" rx="9" fill="#bfe6cd"/>' +
      '<rect x="-46" y="-60" width="38" height="32" rx="9" fill="#ffe0aa"/>' +
      '<rect x="-2" y="-60" width="38" height="32" rx="9" fill="#f8c9be"/>' +
      '<rect x="42" y="-60" width="38" height="32" rx="9" fill="#d7cff4"/>' +
      '<rect x="-90" y="-22" width="38" height="32" rx="9" fill="#ffe0aa"/>' +
      '<rect x="-46" y="-22" width="38" height="32" rx="9" fill="#c8e6f5"/>' +
      '<rect x="-2" y="-22" width="38" height="32" rx="9" fill="#bfe6cd"/>' +
      '<rect x="42" y="-22" width="38" height="32" rx="9" fill="#ffe9ad"/>' +
      '<rect x="-90" y="16" width="38" height="32" rx="9" fill="#d7cff4"/>' +
      '<rect x="-46" y="16" width="38" height="32" rx="9" fill="#f8c9be"/>' +
      '<rect x="-2" y="16" width="38" height="32" rx="9" fill="#ffe0aa"/>' +
      '<rect x="42" y="16" width="38" height="32" rx="9" fill="#c8e6f5"/>' +
      '<g fill="#fff" opacity=".9">' +
      '<circle cx="-27" cy="-44" r="5.5"/>' +
      '<path d="M17 -50 l2.3 4.8 4.8 2.3 -4.8 2.3 -2.3 4.8 -2.3 -4.8 -4.8 -2.3 4.8 -2.3z"/>' +
      '<circle cx="-71" cy="-6" r="5.5"/>' +
      '<circle cx="61" cy="-6" r="5.5"/>' +
      '<path d="M-77 27 h12 M-71 21 v12" stroke="#fff" stroke-width="3.4" stroke-linecap="round" fill="none"/>' +
      '<circle cx="17" cy="32" r="5.5"/>' +
      '<circle cx="-27" cy="32" r="5.5"/>' +
      '<circle cx="61" cy="32" r="5.5"/>' +
      '</g>' +
      '</g>' +
      '</g>' +
      '<g transform="translate(232 250)">' +
      '<ellipse cx="2" cy="3" rx="22" ry="5.5" fill="#6b4521" opacity=".22"/>' +
      '<g transform="scale(.68)"><use href="#wMeeple" fill="#ef8d74"/></g>' +
      '</g>' +
      '<g transform="translate(142 274)">' +
      '<ellipse cx="2" cy="2" rx="19" ry="4.5" fill="#6b4521" opacity=".2"/>' +
      '<g transform="scale(.56)"><use href="#wMeeple" fill="#7dbb8d"/></g>' +
      '</g>' +
      '<g transform="translate(506 250) rotate(5)">' +
      '<ellipse cx="4" cy="72" rx="64" ry="9" fill="#7a4a20" opacity=".16"/>' +
      '<rect x="-62" y="-56" width="124" height="124" rx="17" fill="#d9a76c"/>' +
      '<rect x="-62" y="-62" width="124" height="124" rx="17" fill="url(#wBoardWood)" stroke="#d3a367" stroke-width="2.5"/>' +
      '<g stroke="#ab7c49" stroke-width="2" opacity=".8">' +
      '<path d="M-41 -41 V41 M-20 -41 V41 M0 -41 V41 M20 -41 V41 M41 -41 V41"/>' +
      '<path d="M-41 -41 H41 M-41 -20 H41 M-41 0 H41 M-41 20 H41 M-41 41 H41"/>' +
      '</g>' +
      '<g>' +
      '<circle cx="-20" cy="-20" r="10" fill="url(#wStoneB)"/><circle cx="-23" cy="-23.4" r="2.6" fill="#fff" opacity=".55"/>' +
      '<circle cx="0" cy="-20" r="10" fill="url(#wStoneW)" stroke="#bcc6bc" stroke-width="1.4"/><circle cx="-3" cy="-23.4" r="2.6" fill="#fff"/>' +
      '<circle cx="20" cy="0" r="10" fill="url(#wStoneB)"/><circle cx="17" cy="-3.4" r="2.6" fill="#fff" opacity=".55"/>' +
      '<circle cx="0" cy="0" r="10" fill="url(#wStoneW)" stroke="#bcc6bc" stroke-width="1.4"/><circle cx="-3" cy="-3.4" r="2.6" fill="#fff"/>' +
      '<circle cx="0" cy="20" r="10" fill="url(#wStoneB)"/><circle cx="-3" cy="16.6" r="2.6" fill="#fff" opacity=".55"/>' +
      '<circle cx="20" cy="20" r="10" fill="url(#wStoneW)" stroke="#bcc6bc" stroke-width="1.4"/><circle cx="17" cy="16.6" r="2.6" fill="#fff"/>' +
      '<circle cx="-20" cy="20" r="10" fill="url(#wStoneW)" stroke="#bcc6bc" stroke-width="1.4"/><circle cx="-23" cy="16.6" r="2.6" fill="#fff"/>' +
      '<circle cx="41" cy="-20" r="10" fill="url(#wStoneB)"/><circle cx="38" cy="-23.4" r="2.6" fill="#fff" opacity=".55"/>' +
      '</g>' +
      '</g>' +
      '<g>' +
      '<ellipse cx="566" cy="364" rx="18" ry="5" fill="#7a4a20" opacity=".18"/>' +
      '<circle cx="558" cy="348" r="15" fill="url(#wStoneB)"/><circle cx="553" cy="342.6" r="4" fill="#fff" opacity=".55"/>' +
      '<circle cx="584" cy="330" r="12" fill="url(#wStoneW)" stroke="#bfc8bf" stroke-width="1.8"/><circle cx="580.4" cy="326" r="3.2" fill="#fff"/>' +
      '</g>' +
      '<g transform="translate(360 326) rotate(-8)">' +
      '<ellipse cx="2" cy="56" rx="52" ry="10" fill="#7a4a20" opacity=".2"/>' +
      '<rect x="-48" y="-42" width="96" height="96" rx="22" fill="#e6c295"/>' +
      '<rect x="-48" y="-48" width="96" height="96" rx="22" fill="url(#wDice)" stroke="#eed9bd" stroke-width="3"/>' +
      '<path d="M-32 -29 Q-16 -40 4 -37" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round"/>' +
      '<g fill="#e07a4e">' +
      '<circle cx="-24" cy="-24" r="8.5"/><circle cx="24" cy="-24" r="8.5"/>' +
      '<circle cx="0" cy="0" r="8.5"/><circle cx="-24" cy="24" r="8.5"/><circle cx="24" cy="24" r="8.5"/>' +
      '</g>' +
      '</g>' +
      '<g transform="translate(440 350) rotate(11)">' +
      '<ellipse cx="2" cy="29" rx="27" ry="6" fill="#7a4a20" opacity=".2"/>' +
      '<rect x="-26" y="-23" width="52" height="52" rx="13" fill="#a9cfa0"/>' +
      '<rect x="-26" y="-26" width="52" height="52" rx="13" fill="#e9f4e1" stroke="#cfe4c4" stroke-width="2.5"/>' +
      '<g fill="#5da06a"><circle cx="-11" cy="-11" r="5"/><circle cx="0" cy="0" r="5"/><circle cx="11" cy="11" r="5"/></g>' +
      '</g>' +
      '<g transform="translate(94 366) rotate(-16) scale(.82) translate(-50 -50)"><use href="#wPuz" fill="#ffd472" stroke="#edb648" stroke-width="3.5"/></g>' +
      '<g transform="translate(120 114) rotate(-18) scale(.64) translate(-50 -50)"><use href="#wPuz" fill="#d3c7f5" stroke="#b9abe9" stroke-width="4"/></g>' +
      '<use href="#wSpark" transform="translate(300 88) scale(1)" fill="#ffc854"/>' +
      '<use href="#wSpark" transform="translate(420 112) scale(.6)" fill="#ffffff"/>' +
      '<use href="#wSpark" transform="translate(482 68) scale(.7)" fill="#ff9f88"/>' +
      '<use href="#wSpark" transform="translate(70 222) scale(.6)" fill="#9fd4a8"/>' +
      '<use href="#wSpark" transform="translate(612 238) scale(.62)" fill="#ffc854"/>' +
      '<use href="#wSpark" transform="translate(246 54) scale(.46)" fill="#ffffff"/>' +
      '<use href="#wSpark" transform="translate(356 194) scale(.5)" fill="#ffc854"/>' +
      '</svg>' +
      '<div class="bpl-copy">' +
      '<span class="bpl-eyebrow">' +
      '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.6 7.2V5.4a3.4 3.4 0 0 1 6.8 0v1.8" fill="none" stroke="#a05a2a" stroke-width="1.9" stroke-linecap="round"/><rect x="2.6" y="7" width="10.8" height="7.2" rx="2.6" fill="#a05a2a"/><circle cx="8" cy="10.4" r="1.3" fill="#f8e6d1"/><rect x="7.3" y="10.8" width="1.4" height="2.2" rx=".7" fill="#f8e6d1"/></svg>' +
      '부모님 잠금' +
      '</span>' +
      '<h2>부모님이 먼저 열어 주세요</h2>' +
      '<p>아이가 놀이를 시작하기 전에 부모님이 잠금을 풀어 주세요.<br>오른쪽에서 비밀번호나 패턴을 입력하면 놀 시간을 고를 수 있어요.</p>' +
      '</div>' +
      '</section>' +
      '<section class="bpl-studio" aria-label="부모 잠금 입력">' +
      '<div class="bpl-wood">' +
      '<div class="bpl-panel">' +
      '<div class="bpl-emblem" aria-hidden="true">' +
      '<svg viewBox="0 0 26 26"><path d="M7.4 11.4V8.8a5.6 5.6 0 0 1 11.2 0v2.6" fill="none" stroke="#c4703a" stroke-width="3" stroke-linecap="round"/><rect x="4.2" y="11" width="17.6" height="12.2" rx="4.4" fill="#c4703a"/><circle cx="13" cy="16.6" r="2.1" fill="#fff3e2"/><rect x="11.9" y="17.2" width="2.2" height="3.6" rx="1.1" fill="#fff3e2"/></svg>' +
      '</div>' +
      '<h2 id="bplLockTitle">잠금을 풀어 주세요</h2>' +
      '<p class="bpl-panel-sub">비밀번호나 패턴으로 열 수 있어요</p>' +
      '<div class="bpl-tabs" role="tablist" aria-label="잠금 방식">' +
      '<button type="button" role="tab" class="bpl-tab bpg-tab on" data-bpg-tab="pin" aria-selected="true" aria-controls="bplPanePin">' +
      '<svg viewBox="0 0 18 18" aria-hidden="true"><circle cx="5" cy="5" r="2.1" fill="currentColor"/><circle cx="13" cy="5" r="2.1" fill="currentColor"/><circle cx="5" cy="13" r="2.1" fill="currentColor"/><circle cx="13" cy="13" r="2.1" fill="currentColor"/></svg>' +
      '비밀번호' +
      '</button>' +
      '<button type="button" role="tab" class="bpl-tab bpg-tab" data-bpg-tab="pat" aria-selected="false" aria-controls="bplPanePat">' +
      '<svg viewBox="0 0 18 18" aria-hidden="true"><path d="M4 13 L4 5 L13 5 L13 13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="4" cy="13" r="2.3" fill="currentColor"/><circle cx="13" cy="13" r="2.3" fill="currentColor"/><circle cx="4" cy="5" r="2.3" fill="currentColor"/><circle cx="13" cy="5" r="2.3" fill="currentColor"/></svg>' +
      '패턴' +
      '</button>' +
      '</div>' +
      '<section class="bpl-pane bpg-pane" id="bplPanePin" data-bpg-pane="pin" role="tabpanel" aria-label="비밀번호 입력">' +
      '<div class="bpl-dots bpg-dots" aria-hidden="true"><span></span><span></span><span></span><span></span></div>' +
      '<div class="bpl-pad">' +
      '<button type="button" class="bpl-key" data-bpg-k="1">1</button>' +
      '<button type="button" class="bpl-key" data-bpg-k="2">2</button>' +
      '<button type="button" class="bpl-key" data-bpg-k="3">3</button>' +
      '<button type="button" class="bpl-key" data-bpg-k="4">4</button>' +
      '<button type="button" class="bpl-key" data-bpg-k="5">5</button>' +
      '<button type="button" class="bpl-key" data-bpg-k="6">6</button>' +
      '<button type="button" class="bpl-key" data-bpg-k="7">7</button>' +
      '<button type="button" class="bpl-key" data-bpg-k="8">8</button>' +
      '<button type="button" class="bpl-key" data-bpg-k="9">9</button>' +
      '<button type="button" class="bpl-key bpl-key-soft" data-bpg-k="clear">전체삭제</button>' +
      '<button type="button" class="bpl-key" data-bpg-k="0">0</button>' +
      '<button type="button" class="bpl-key bpl-key-del" data-bpg-k="del" aria-label="지우기">' +
      '<svg viewBox="0 0 20 18" aria-hidden="true"><path d="M8 2.6 H15.8 a2.5 2.5 0 0 1 2.5 2.5 v7.8 a2.5 2.5 0 0 1 -2.5 2.5 H8 L2.6 9 Z" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round"/><path d="M10.8 6.5 L14.8 10.5 M14.8 6.5 L10.8 10.5" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/></svg>' +
      '지우기' +
      '</button>' +
      '</div>' +
      '</section>' +
      '<section class="bpl-pane bpg-pane" id="bplPanePat" data-bpg-pane="pat" role="tabpanel" aria-label="패턴 입력" hidden>' +
      '<div class="bpl-patbox bpg-patbox" id="bplPatbox">' +
      '<svg class="bpl-patsvg bpg-patsvg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">' +
      '<polyline id="bplPatLine" points="" fill="none" stroke="#d78141" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" opacity=".55" vector-effect="non-scaling-stroke"/>' +
      '</svg>' +
      '<div class="bpl-patgrid bpg-patgrid">' +
      '<div class="bpl-patdot bpg-patdot"><span></span></div><div class="bpl-patdot bpg-patdot"><span></span></div><div class="bpl-patdot bpg-patdot"><span></span></div>' +
      '<div class="bpl-patdot bpg-patdot"><span></span></div><div class="bpl-patdot bpg-patdot"><span></span></div><div class="bpl-patdot bpg-patdot"><span></span></div>' +
      '<div class="bpl-patdot bpg-patdot"><span></span></div><div class="bpl-patdot bpg-patdot"><span></span></div><div class="bpl-patdot bpg-patdot"><span></span></div>' +
      '</div>' +
      '</div>' +
      '<p class="bpl-patint">점 4개 이상을 이어 그려 주세요</p>' +
      '</section>' +
      '<div class="bpl-err bpg-err" role="status" aria-live="polite"></div>' +
      '<div class="bpl-foot">' +
      '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M7 12.4 C3 9.6 1.4 7.6 1.4 5.4 A2.9 2.9 0 0 1 7 3.8 A2.9 2.9 0 0 1 12.6 5.4 C12.6 7.6 11 9.6 7 12.4 Z" fill="#ffb49c"/></svg>' +
      '부모님만 여실 수 있어요' +
      '</div>' +
      '</div>' +
      '</div>' +
      '</section>' +
      '</div>';
    var lockSubEl = $('.bpl-panel-sub', elLock), lockH2El = $('.bpl-welcome h2', elLock), lockPEl = $('.bpl-welcome p', elLock);
    lockDef = { sub: lockSubEl.textContent, h2: lockH2El.textContent, p: lockPEl.innerHTML, els: { sub: lockSubEl, h2: lockH2El, p: lockPEl } };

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
      '<div class="bpg-st"><b>☁️ 원격 연결 주소</b><span>루틴 확인 앱이 보내는 잠금·해제·시간 연장 신호를 5초마다 확인하고, 오늘 사용 시간을 루틴 확인 앱에 보내요. 주소를 넣으면 엄마 폰에서 잠금과 시간을 조절할 수 있어요.</span></div>' +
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
  function lockShake() { var c = $('.bpl-wood', elLock) || $('.bpg-card', elLock); if (!c) return; c.classList.remove('shake'); void c.offsetWidth; c.classList.add('shake'); }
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
      /* 선 좌표는 viewBox(0 0 100 100) 기준 — 박스 크기와 무관하게 점 가운데를 정확히 잇는다 */
      line.setAttribute('points', seq.map(function (i) { return ((i % 3 + 0.5) * 100 / 3).toFixed(1) + ',' + ((Math.floor(i / 3) + 0.5) * 100 / 3).toFixed(1); }).join(' '));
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
    var maxPick = pickMaxMin();
    var hi = maxPick > 0 ? maxPick : MIN_MIN;
    pickMin = Math.max(MIN_MIN, Math.min(hi, Math.round(Number(min) || DEF_MIN)));
    lastPick = pickMin;
    var v = $('#bpPickVal', elPick); if (v) v.textContent = pickMin;
    $$('.bpg-chip', elPick).forEach(function (c) {
      var m = +c.getAttribute('data-bp-min');
      var ok = m <= maxPick;
      c.disabled = !ok;
      var on = ok && m === pickMin;
      c.classList.toggle('on', on); c.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var minus = $('[data-bp-adj="-1"]', elPick), plus = $('[data-bp-adj="1"]', elPick);
    if (minus) minus.disabled = pickMin <= MIN_MIN;
    if (plus) plus.disabled = pickMin >= hi;
  }
  /* 오늘 남은 시간을 함께 알려 준다 (기본 30분 + 부모 연장분) */
  function defaultPickNote() {
    var rem = dayRemainingMin(), max = pickMaxMin();
    if (max >= MAX_MIN) return '한 번에 <b>' + MAX_MIN + '분</b>까지 놀 수 있어요 · 오늘 남은 시간 <b>' + rem + '분</b>';
    return '오늘 남은 시간이 <b>' + rem + '분</b> 남았어요 · 한 번에 <b>' + max + '분</b>까지';
  }
  function pickNote(txt) {
    var n = $('#bpPickNote', elPick); if (!n) return;
    n.innerHTML = txt || defaultPickNote();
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
  function openUnlock(remote, noteHtml) {
    rollDay();
    if (dayRemainingMs() <= 0) {
      lockErr('오늘 ' + dayLimitMin() + '분 다 썼어요 · 루틴체크에서 시간을 늘려 주세요');
      applyScreen();
      return;
    }
    cfg.unlockedUntil = now() + UNLOCK_MS;
    save();
    endHide();
    settingsClose();
    setPick(Math.min(lastPick || DEF_MIN, pickMaxMin()));
    pickNote(noteHtml || '');
    applyScreen();
  }
  function startSession(min) {
    rollDay();
    var maxPick = pickMaxMin();
    if (maxPick < MIN_MIN) { applyScreen(); return; }
    var hi = Math.min(MAX_MIN, maxPick);
    min = Math.max(MIN_MIN, Math.min(hi, Math.round(Number(min) || DEF_MIN)));
    cfg.sessionMin = min;
    cfg.sessionTotal = min * 60000;
    cfg.sessionEndAt = now() + cfg.sessionTotal;
    cfg.unlockedUntil = 0;
    lastTickAt = now(); lastSaveAt = now();
    save();
    settingsClose();
    applyScreen();
    injectChip();
    pushStatus();
    try { if (window.BP && BP.restStartNow) BP.restStartNow(); } catch (e) { }
  }
  function paintEndText() {
    if (!elEnd) return;
    var tEl = $('#bpEndTitle', elEnd), sEl = $('.bpg-sub', elEnd);
    if (!tEl || !sEl) return;
    if (dayExhausted()) {
      tEl.textContent = '오늘 ' + dayLimitMin() + '분 다 썼어요';
      sEl.innerHTML = '부모님이 시간을 늘려 주시면 더 놀 수 있어요 😊<br>루틴체크에서 ＋10분 · ＋20분 · ＋30분을 눌러 주세요';
    } else {
      tEl.textContent = '놀이 시간이 끝났어요!';
      sEl.innerHTML = '오늘은 여기까지! 더 놀고 싶으면<br>부모님께 다시 열어 달라고 해요 😊';
    }
  }
  function endSession() {
    cfg.sessionEndAt = 0; cfg.sessionTotal = 0; cfg.unlockedUntil = 0;
    save();
    try { if (window.BP && BP.restStopNow) BP.restStopNow(); } catch (e) { }
    forceHome();
    removeChips();
    endOpen = true;
    paintEndText();
    applyScreen();
    elEnd.hidden = false;
    var ok = $('[data-bpg-act="endok"]', elEnd);
    try { ok.focus({ preventScroll: true }); } catch (e) { }
    pushStatus();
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
    pushStatus();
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
  function paintLockText() {
    if (!lockDef) return;
    var ex = dayExhausted();
    elLock.classList.toggle('bp-exhausted', !!ex);
    elLock.setAttribute('data-exhausted', ex ? '1' : '0');
    lockDef.els.sub.textContent = ex ? ('오늘 ' + dayLimitMin() + '분 다 썼어요') : lockDef.sub;
    lockDef.els.h2.textContent = ex ? '오늘 놀이 시간을 다 썼어요' : lockDef.h2;
    lockDef.els.p.innerHTML = ex
      ? ('오늘 ' + dayLimitMin() + '분을 다 썼어요.<br>부모님이 루틴체크에서 시간을 늘려 주시면 더 놀 수 있어요.')
      : lockDef.p;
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
      paintLockText();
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
    var homeChips = document.querySelector('#app .home-top .home-chips');
    var barR = homeChips ? null : document.querySelector('#app .bar .bar-r');
    var bar = (homeChips || barR) ? null : document.querySelector('#app .bar');
    var host = homeChips || barR || bar || document.querySelector('#app .home-top');
    if (!host) return;
    var el = $('.bp-sess');
    if (!el || el.parentNode !== host) {
      if (el) el.remove();
      el = document.createElement('div');
      el.className = 'bp-sess';
      el.setAttribute('role', 'timer');
      el.setAttribute('aria-label', '남은 놀이 시간');
      el.innerHTML = '<span class="bp-sess-ic" aria-hidden="true">⏳</span><b data-bp-sess-t>--:--</b>';
      if (homeChips || barR || bar) host.insertBefore(el, host.firstChild); else host.appendChild(el);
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
    s.textContent = txt || (cfg.execUrl ? '연결됨 · 원격 잠금·해제·시간 연장 신호를 5초마다 확인해요' : '아직 연결 전이에요');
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
      if (!u) { cfg.execUrl = ''; save(); execState('주소를 비웠어요 · 원격 잠금/해제를 멈춰요'); setMsg($('#bpSetMsg', elSet), ''); return; }
      if (!validExec(u)) { execState('https://script.google.com/… 주소를 넣어 주세요'); var s = $('#bpExecState', elSet); if (s) s.setAttribute('data-k', 'err'); return; }
      cfg.execUrl = u; save(); if (inp) inp.value = u;
      execState('저장했어요 · 원격 잠금·해제·시간 연장 신호를 5초마다 확인해요');
      setMsg($('#bpSetMsg', elSet), '');
      lastPoll = 0;
      pollRemote(true);
      pushStatus();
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
  function postSave(day, bodyObj, done) {
    if (!cfg.execUrl) { if (done) done(false); return; }
    try {
      var url = endpoint({ action: 'backupSave', day: day, _: now() });
      fetch(url, {
        method: 'POST', mode: 'no-cors', cache: 'no-store', keepalive: true,
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(bodyObj)
      }).then(function () { if (done) done(true); }).catch(function () { if (done) done(false); });
    } catch (e) { if (done) done(false); }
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
    var got = [], todays = [];
    /* 같은 폴링 안에 여러 개가 있으면 시각 순으로 처리해 마지막 명령이 이긴다 */
    cmds.slice().sort(function (a, b) { return Number((a && a.ts) || 0) - Number((b && b.ts) || 0); })
      .forEach(function (c) {
        if (!c || (c.kind !== 'brain_unlock' && c.kind !== 'brain_lock' && c.kind !== 'brain_extend') || typeof c.id !== 'string' || !c.id) return;
        var id = String(c.id);
        if (cfg.seen.indexOf(id) >= 0) return;       // 같은 id 는 한 번만
        cfg.seen.push(id);
        got.push(id);
        if (String(c.targetDate || '') !== todayISO()) return;   // 날짜가 지난 명령은 버린다
        todays.push(c);
      });
    if (!got.length) return;
    if (cfg.seen.length > SEEN_MAX) cfg.seen = cfg.seen.slice(-SEEN_MAX);
    rollDay();
    todays.forEach(function (c) {
      if (c.kind === 'brain_lock') remoteLockNow();
      else if (c.kind === 'brain_unlock') applyRemoteUnlock();
      else if (c.kind === 'brain_extend') applyRemoteExtend(c);
    });
    save();
    statusDirty = true;
    ackRemote(got);
  }
  /* 부모가 원격으로 열어 줌 — 노는 중이면 세션은 그대로 두고, 오늘 시간을 다 썼으면 잠금을 유지한다 */
  function applyRemoteUnlock() {
    if (sessionActive()) return;
    if (dayRemainingMs() <= 0) { applyScreen(); return; }
    cfg.unlockedUntil = now() + UNLOCK_MS;
    endHide();
    settingsClose();
    setPick(Math.min(lastPick || DEF_MIN, pickMaxMin()));
    pickNote('부모님이 열어 주셨어요! 오늘 남은 시간 <b>' + dayRemainingMin() + '분</b>');
    applyScreen();
  }
  /* 부모가 원격으로 ＋10/20/30분 — 오늘 허용 시간(extraMin)을 늘린다.
     잠겨 있던 상태(오늘 다 썼어요)여도 시간 고르기 창을 바로 열어 새로고침 없이 이어서 놀 수 있게 한다 */
  function applyRemoteExtend(c) {
    var add = Math.max(0, Math.min(MAX_EXTRA_MIN, Math.round(Number(c.minutes) || 0)));
    var prevExtra = cfg.extraMin;
    cfg.extraMin = Math.max(0, Math.min(MAX_EXTRA_MIN, prevExtra + add));
    var added = cfg.extraMin - prevExtra;
    if (added <= 0) { applyScreen(); return; }
    if (!sessionActive()) {
      cfg.unlockedUntil = now() + UNLOCK_MS;
      endHide();
      settingsClose();
      setPick(Math.min(lastPick || DEF_MIN, pickMaxMin()));
      pickNote('부모님이 <b>＋' + added + '분</b> 늘려 주셨어요! 오늘 남은 시간 <b>' + dayRemainingMin() + '분</b>');
    }
    applyScreen();
  }
  /* 원격 잠금 — 놀이 세션·시간 고르는 창·원격 해제 시간을 바로 비우고, 열려 있던 게임을 닫아
     새로고침 없이 잠금 게이트를 덮는다 (brain_lock) */
  function remoteLockNow() {
    cfg.unlockedUntil = 0; cfg.sessionEndAt = 0; cfg.sessionTotal = 0; cfg.sessionMin = 0;
    save();
    settingsClose();
    endHide();
    removeChips();
    try { if (window.BP && BP.restStopNow) BP.restStopNow(); } catch (e) { }
    try { if (window.BP && BP.forceHome) BP.forceHome(); } catch (e) { }
    applyScreen();
    resetLock();
  }

  /* ---------- 오늘 사용 시간 보고 · 원격 명령 확인(ack) — 확인 파일(2099-12-30) ---------- */
  var ackBusy = false, pendingAck = [], statusDirty = false, lastStatusAt = 0;
  function statusPayload() {
    rollDay();
    var usedMs = Math.min(dayLimitMs(), Math.max(0, cfg.dayUsedMs));
    var limitMin = dayLimitMin();
    var remMs = Math.max(0, limitMin * 60000 - usedMs);
    var usedMin = Math.floor(usedMs / 60000);
    return {
      day: cfg.dayKey,
      todayUsedMin: usedMin,
      todayUsedSec: Math.floor(usedMs / 1000),
      todayLimitMin: limitMin,
      extraMin: cfg.extraMin,
      remainingMin: Math.max(0, limitMin - usedMin),
      remainingSec: Math.ceil(remMs / 1000),
      playing: sessionActive(),
      exhausted: remMs <= 0,
      updatedAt: new Date().toISOString()
    };
  }
  function pushStatus() {
    if (!cfg.execUrl) return;
    statusDirty = true;
    flushAck();
  }
  function maybePushStatus() {
    if (!cfg.execUrl) return;
    var t = now();
    if (sessionActive() && t - lastStatusAt >= 10000) statusDirty = true;   // 노는 동안 10초마다 오늘 사용 시간 보고
    if (statusDirty || pendingAck.length) flushAck();
  }
  function ackRemote(ids) {
    if (!cfg.execUrl) return;
    (ids || []).forEach(function (id) { id = String(id); if (pendingAck.indexOf(id) < 0) pendingAck.push(id); });
    statusDirty = true;
    flushAck();
  }
  function flushAck() {
    if (!cfg.execUrl || ackBusy) return;
    if (!pendingAck.length && !statusDirty) return;
    ackBusy = true;
    var ids = pendingAck.slice();
    jsonp({ action: 'backupGet', day: ACK_DAY }, function (ok, res) {
      if (!ok || !res || res.ok === false) { ackBusy = false; lastStatusAt = now(); return; }   // 다음 폴링에 다시
      var d = res.data || {};
      var prevSt = (d.state && typeof d.state === 'object') ? d.state : null;
      var prev = (prevSt && Array.isArray(prevSt.ctl)) ? prevSt.ctl.map(String) : [];
      ids.forEach(function (id) { if (prev.indexOf(String(id)) < 0) prev.push(String(id)); });
      var st = {
        ack: (prevSt && Array.isArray(prevSt.ack)) ? prevSt.ack : [],
        ctl: prev.slice(-80),
        at: new Date().toISOString(),
        bg: statusPayload()
      };
      if (prevSt && prevSt.totals) st.totals = prevSt.totals;
      postSave(ACK_DAY, { app: 'braingame-ack', version: 1, savedAt: new Date().toISOString(), state: st }, function () {
        ackBusy = false;
        pendingAck = pendingAck.filter(function (id) { return ids.indexOf(id) < 0; });
        statusDirty = false;
        lastStatusAt = now();
        if (pendingAck.length || statusDirty) flushAck();
      });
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
  var lastTickAt = now(), lastSaveAt = now(), lastChipMin = -1;
  function syncTodayChip() {
    var m = dayUsedMin();
    if (m === lastChipMin) return;
    lastChipMin = m;
    try { if (window.BP && BP.refreshTodayChip) BP.refreshTodayChip(); } catch (e) { }
  }
  function tick() {
    if (!built) return;
    var t = now();
    rollDay();
    if (cfg.sessionEndAt) {
      /* 실제로 노는 동안의 시간을 오늘 사용 시간에 쌓는다 (새로고침·앱 종료로 공백이 생기면 그 시간은 세지 않는다).
         틱이 종료 시각을 넘겨서 돌았을 때도 종료 시각까지는 정확히 더한다. */
      var until = Math.min(t, cfg.sessionEndAt);
      var delta = Math.max(0, until - lastTickAt);
      if (delta) cfg.dayUsedMs = Math.min(dayLimitMs(), cfg.dayUsedMs + delta);
      if (sessionActive() && t - lastSaveAt >= 4000) { save(); lastSaveAt = t; }
    }
    lastTickAt = t;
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
    syncTodayChip();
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
        sessionMin: cfg.sessionMin, hasPin: !!cfg.pin, hasPat: !!cfg.pat, execUrl: cfg.execUrl, seen: cfg.seen.slice(),
        dayKey: cfg.dayKey, dayUsedMs: cfg.dayUsedMs, dayUsedMin: dayUsedMin(),
        todayLimitMin: dayLimitMin(), extraMin: cfg.extraMin, remainingMs: dayRemainingMs(), remainingMin: dayRemainingMin(),
        pickMax: pickMaxMin(), pick: pickMin, exhausted: dayExhausted()
      };
    },
    _pollNow: function () { pollRemote(true); }
  };

  /* ---------- boot ---------- */
  function init() {
    takeExecParam();
    rollDay();
    /* 오래 남은 상태 정리 */
    if (cfg.sessionEndAt && cfg.sessionEndAt <= now()) { cfg.sessionEndAt = 0; cfg.sessionTotal = 0; cfg.sessionMin = 0; save(); }
    if (cfg.unlockedUntil && cfg.unlockedUntil <= now()) { cfg.unlockedUntil = 0; save(); }
    buildDom();
    applyScreen();
    tick();
    setInterval(tick, 250);
    setInterval(function () { pollRemote(false); maybePushStatus(); }, POLL_MS);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) { tick(); pollRemote(true); }
      else pushStatus();                    /* 앱을 가리면 지금까지의 사용 시간을 바로 보고 */
    });
    window.addEventListener('online', function () { pollRemote(true); });
    window.addEventListener('focus', function () { pollRemote(true); });
    window.addEventListener('pagehide', function () { pushStatus(); });
    window.addEventListener('hashchange', function () {
      if (screenState() !== 'play') { if (currentRoute()) forceHome(); }
      else setTimeout(function () { try { injectChip(); } catch (e) { } }, 0);
    });
    pollRemote(true);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
