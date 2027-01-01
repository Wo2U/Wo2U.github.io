// AvatarVault 固定入口旧 Service Worker 自清理版（2027-01-02）
// 旧版把 88vrc.dynv6.net 的所有请求 SW 反代到隧道域名，跨域 fetch 无法携带第一方 Session Cookie，
// 导致管理员登录后会话丢失、管理后台 404/按钮不显示。
// 新版不再做反代：任何仍被旧 SW 控制的请求一律 302 到当前存活节点，保证站点在真实域名下以第一方 Cookie 运行。
const ORIGIN = self.location.origin;
const TOPIC_ALTARE = 'avxsync-altare-7f3c9d2e1b6a4c58';
let baseCache = { u: '', t: 0 };
function rank(u) {
  if (u.includes('trycloudflare.com')) return 0;
  if (u.includes('pinggy-free.link')) return 1;
  return 2;
}
async function urlsFrom(topic) {
  try {
    const r = await fetch('https://ntfy.sh/' + topic + '/json?poll=1&since=12h&_=' + Date.now(), { cache: 'no-store' });
    const txt = await r.text();
    let best = null;
    for (const line of txt.split('\n')) {
      if (!line.trim()) continue;
      try {
        const j = JSON.parse(line);
        if (j.event !== 'message' || !j.message) continue;
        const toks = String(j.message).split(/\s+/).filter(t => /^https:\/\//.test(t));
        if (toks.length && (!best || j.time > best.time)) best = { toks: toks, time: j.time };
      } catch (e) {}
    }
    if (!best) return [];
    const uniq = [];
    for (const t of best.toks) if (!uniq.includes(t)) uniq.push(t);
    uniq.sort((a, b) => rank(a) - rank(b));
    return uniq;
  } catch (e) { return []; }
}
async function alive(u) {
  try {
    const r = await fetch(u.replace(/\/+$/, '') + '/healthz?_=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return false;
    const t = await r.text();
    return /ok/i.test(t) && t.length < 200;
  } catch (e) { return false; }
}
async function pickBase(force) {
  if (!force && Date.now() - baseCache.t < 15000 && baseCache.u) return baseCache.u;
  const cands = await urlsFrom(TOPIC_ALTARE);
  for (const u of cands) {
    if (await alive(u)) { baseCache = { u: u.replace(/\/+$/, ''), t: Date.now() }; return baseCache.u; }
  }
  baseCache = { u: '', t: 0 };
  return '';
}
self.addEventListener('install', e => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  const req = event.request;
  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== ORIGIN) return;
  if (url.pathname === '/sw.js') return;
  event.respondWith((async () => {
    const base = await pickBase(true);
    if (!base) {
      return new Response('<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="3"><body style="background:#0f172a;color:#e2e8f0;font-family:system-ui;text-align:center;padding-top:18vh"><h2>正在连接 AvatarVault 节点…</h2><p>3 秒后自动重试</p></body>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
    }
    const path = (url.pathname === '/' || url.pathname === '/index.html') ? '/wall/' : url.pathname;
    return Response.redirect(base + path + url.search, 302);
  })());
});
