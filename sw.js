/* 두뇌 팡팡 놀이터 — Service Worker (100% 오프라인 PWA)
   install 단계에서 HTML·CSS·JS·폰트·포켓몬 100종 스프라이트·아이콘을 전부 pre-cache
   v9 — 부모 잠금·1회 시간 설정·원격 잠금 해제(js/guard.js) 프리캐시 추가
   v10 — 오목 🎯 연습모드(자유 연습·스킬 연습) · 11×11 넓은 칸 판 + 판 크기 선택 · AI 쉬움 완화
   v11 — 부모 잠금 화면 2안(우드·크림 2단 스튜디오) 적용 — guard.js · style.css
   v12 — 상단 남은 시간 ⏳ MM:SS 칩을 홈 우측 칩 줄·게임 바 우측 줄로 정렬 통일
   v13 — 🔒 원격 잠금(brain_lock) 수신부 — 열려 있던 게임·놀이 세션·시간 고르기 창을 바로 닫고 5초 폴링으로 새로고침 없이 잠금 게이트 (guard.js)
   v14 — 오목 🎯 연습모드 제거(AI 쉬움·보통·어려움 + 2인용 4개 모드 · 판 크기 11×11/15×15 선택 유지) · game-omok.js · style.css
   v15 — 오늘 사용 시간(기본 30분 + 부모 연장분) · brain_extend(＋10/20/30분) 원격 수신 · 잠금 화면 「오늘 30분 다 썼어요」 ·
         확인 파일(2099-12-30) state.bg 로 오늘 사용량 보고 (guard.js · style.css) */
var CACHE = 'bp-cache-v16';
var PRECACHE = [
  './',
  'index.html',
  'css/style.css',
  'manifest.webmanifest',
  'favicon.ico',
  'fonts/BithumbGothicOriginal.woff2',
  'fonts/Jua-Regular.ttf',
  'fonts/TmoneyRoundWindExtraBold.woff',
  'fonts/TmoneyRoundWindRegular.woff',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
  'icons/favicon-32.png',
  'js/poke-sprites.js',
  'js/chess-engine.js',
  'js/rush-levels.js',
  'js/core.js',
  'js/guard.js',
  'js/game-maze.js',
  'js/game-sudoku.js',
  'js/game-memory.js',
  'js/game-spot.js',
  'js/game-train.js',
  'js/pair-levels.js',
  'js/game-pair.js',
  'js/game-odd.js',
  'js/game-pattern.js',
  'js/game-tictactoe.js',
  'js/game-omok.js',
  'js/game-chess.js',
  'js/game-rushhour.js',
  'js/game-nonogram.js',
  'js/game-othello.js',
  'js/game-onestroke.js',
  'js/game-wordsearch.js'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return cache.addAll(PRECACHE.map(function (u) { return new Request(u, { cache: 'reload' }); }));
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () {
      return self.clients.claim();
    }).then(function () {
      return self.clients.matchAll({ includeUncontrolled: true, type: 'window' });
    }).then(function (clients) {
      clients.forEach(function (c) { c.postMessage({ type: 'BP_PRECACHE_DONE', cache: CACHE, count: PRECACHE.length }); });
    })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      caches.match('index.html', { ignoreSearch: true }).then(function (r) {
        return r || caches.match('./', { ignoreSearch: true }).then(function (r2) { return r2 || fetch(req); });
      }).catch(function () { return caches.match('index.html'); })
    );
    return;
  }

  /* 쿼리 문자열이 붙은 GET(원격 신호 JSONP·캐시 무효화 요청 등 동적 요청)은 캐시하지 않고 네트워크로 그대로 넘긴다.
     (예전엔 ignoreSearch 매칭 때문에 같은 경로의 JSONP 응답이 캐시에 물려 원격 잠금 해제 폴링이 멈췄다) */
  if (url.search) return;

  event.respondWith(
    caches.match(req).then(function (cached) {
      if (cached) return cached;
      return fetch(req).then(function (res) {
        if (res && res.ok && res.type === 'basic') {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () {
        return caches.match('index.html');
      });
    })
  );
});
