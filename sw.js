// すきま過去問 Service Worker（V2.2）: 起動に要る物はすぐ、解説と図は後から静かにキャッシュする
const SHELL_CACHE = "kaigo-shell-v2.3.0", ASSET_CACHE = "kaigo-assets-v2.3.0";
const CORE = ["./","./index.html","./app.js","./manifest.webmanifest","./favicon.ico","./icon.svg","./icon-192.png","./data/past.json","./data/glossary.json","./data/themes.json","./data/tags.json","./data/ox/songen.json","./data/ox/kihon.json","./data/ox/shakai.json","./data/ox/kankei.json","./data/ox/comm.json","./data/ox/seikatsu.json","./data/ox/kokoro.json","./data/ox/hattatsu.json","./data/ox/ninchi.json","./data/ox/shogai.json","./data/ox/iryo.json","./data/ox/katei.json","./data/ox/sogo.json","./data/notes/songen.json","./data/notes/kihon.json","./data/notes/shakai.json","./data/notes/kankei.json","./data/notes/comm.json","./data/notes/seikatsu.json","./data/notes/kokoro.json","./data/notes/hattatsu.json","./data/notes/ninchi.json","./data/notes/shogai.json","./data/notes/iryo.json","./data/notes/katei.json","./data/notes/sogo.json"];
// fig/ の実ファイル一覧（34件）＋ 解説 data/exp（13件）から作った物。無い物は入れない
const WARM_ASSETS = ["./data/exp/songen.json","./data/exp/kihon.json","./data/exp/shakai.json","./data/exp/kankei.json","./data/exp/comm.json","./data/exp/seikatsu.json","./data/exp/kokoro.json","./data/exp/hattatsu.json","./data/exp/ninchi.json","./data/exp/shogai.json","./data/exp/iryo.json","./data/exp/katei.json","./data/exp/sogo.json","./fig/29-038.png","./fig/29-057.png","./fig/29-093.png","./fig/29-102.png","./fig/29-111.png","./fig/30-043.png","./fig/30-047.png","./fig/30-121.png","./fig/31-022.png","./fig/31-078.png","./fig/31-115.png","./fig/32-042.png","./fig/32-050.png","./fig/33-040.png","./fig/33-051.png","./fig/34-036.png","./fig/35-031.png","./fig/35-070.png","./fig/35-091.png","./fig/35-114.png","./fig/36-071.png","./fig/36-105.png","./fig/37-121.png","./fig/38-049.png","./fig/ill/brain.webp","./fig/ill/colon.webp","./fig/ill/hemi-cane-gait.webp","./fig/ill/muscles.webp","./fig/ill/respiratory-v2.webp","./fig/ill/sci-level-v2.webp","./fig/ill/suction.webp","./fig/ill/swallow.webp","./fig/ill/turn-side.webp","./fig/ill/wc-step.webp"];

// 1つ失敗しても全部を止めない（Promise.allSettled）
const cacheAll = (name, list) => caches.open(name).then(c => Promise.allSettled(list.map(u => c.match(u).then(hit => hit || fetch(u, { cache: "no-cache" }).then(r => r.ok ? c.put(u, r) : null)))));

// 初回は通常どおり有効化。更新は旧版を使用中のタブが閉じるまで待つ。
self.addEventListener("install", e => { e.waitUntil(cacheAll(SHELL_CACHE, CORE)); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("kaigo-") && k !== SHELL_CACHE && k !== ASSET_CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("message", e => {
  if (e.data?.type === "SKIP_WAITING") self.skipWaiting();
  if (e.data?.type === "WARM_ASSETS") e.waitUntil(cacheAll(ASSET_CACHE, WARM_ASSETS));
});
const FONT = /^https:\/\/fonts\.(googleapis|gstatic)\.com$/;
self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.pathname.includes("/fixture/")) return;
  const same = url.origin === self.location.origin;
  if (!same && !FONT.test(url.origin)) return;
  // 履歴で戻った別ページのナビゲーションはブラウザーに任せる。
  if (req.mode === "navigate" && !["./", "./index.html"].some(p => new URL(p, self.registration.scope).pathname === url.pathname)) return;
  if (!same || /\/fig\/|\/icon|favicon\.ico$|apple-touch-icon/.test(url.pathname)) {
    // 図・アイコン・文字: キャッシュ優先
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => { if (r.ok || r.type === "opaque") { const cp = r.clone(); caches.open(ASSET_CACHE).then(c => c.put(req, cp)); } return r; })));
    return;
  }
  // 画面と教材: キャッシュをすぐ返し、裏で新しい物に入れ替える
  e.respondWith(caches.match(req).then(hit => {
    const net = fetch(req).then(r => { if (r.ok) { const cp = r.clone(); caches.open(url.pathname.includes("/data/exp/") ? ASSET_CACHE : SHELL_CACHE).then(c => c.put(req, cp)); } return r; })
      .catch(() => hit || (req.mode === "navigate" ? caches.match("./index.html") : Response.error()));
    if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
    return net;
  }));
});
