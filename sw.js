// AvatarVault fixed-origin reverse proxy (service worker)
// Runs at https://88vrc.dynv6.net/ so the address bar never changes; the live node URL is resolved from ntfy.
const ORIGIN = self.location.origin;
const TOPIC_ALTARE = 'avxsync-altare-7f3c9d2e1b6a4c58';
const TOPIC_MAIN = 'avxsync-7f3c9d2e1b6a4c58';
let baseCache = { u: '', t: 0 };

function rank(u) {
  if (u.includes('trycloudflare.com')) return 0;   // cloudflared quick tunnel: URL 稳定（进程活着就不变）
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
  let cands = await urlsFrom(TOPIC_ALTARE);
  for (const u of cands) { if (await alive(u)) { baseCache = { u: u, t: Date.now() }; return u; } }
  if (!cands.length) cands = await urlsFrom(TOPIC_MAIN);
  for (const u of cands) { if (await alive(u)) { baseCache = { u: u, t: Date.now() }; return u; } }
  baseCache = { u: '', t: 0 };
  return '';
}

const RETRY_HTML = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="3"><body style="background:#0f172a;color:#e2e8f0;font-family:system-ui;text-align:center;padding-top:18vh"><h2>正在连接 AvatarVault 节点…</h2><p style="opacity:.7">3 秒后自动重试；也可直接点下面的节点地址：</p><!--LINKS--></body>';

self.addEventListener('install', e => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', event => {
  const req = event.request;
  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== ORIGIN) return;
  if (url.pathname === '/sw.js') return;
  if (url.pathname === '/__swdebug') {
    event.respondWith((async () => {
      const cands = await urlsFrom(TOPIC_ALTARE);
      const res = [];
      for (const u of cands) { let a = 'err'; try { a = await alive(u); } catch (e) { a = 'EX ' + e; } res.push([u, a]); }
      const mainc = await urlsFrom(TOPIC_MAIN);
      return new Response(JSON.stringify({ cands: cands, res: res, mainc: mainc, base: baseCache }, null, 1), { headers: { 'content-type': 'application/json' } });
    })());
    return;
  }

  event.respondWith((async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const base = await pickBase(attempt > 0);
      if (!base) break;
      try {
        const headers = new Headers();
        for (const h of ['accept', 'accept-language', 'content-type', 'range', 'x-requested-with', 'if-none-match', 'if-modified-since']) {
          const v = req.headers.get(h);
          if (v) headers.set(h, v);
        }
        const init = { method: req.method, headers: headers, redirect: 'follow', cache: 'no-store' };
        if (req.method !== 'GET' && req.method !== 'HEAD') init.body = await req.arrayBuffer();
        const r = await fetch(base + url.pathname + url.search, init);
        if (r.status >= 500) { baseCache = { u: '', t: 0 }; if (attempt === 0) continue; }
        const h = new Headers(r.headers);
        h.delete('content-encoding'); h.delete('content-length'); h.delete('transfer-encoding');
        h.delete('content-security-policy'); h.delete('content-security-policy-report-only');
        return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
      } catch (e) {
        baseCache = { u: '', t: 0 };
      }
    }
    let links = '';
    try {
      const cs = await urlsFrom(TOPIC_ALTARE);
      links = cs.map(function (u) { return '<p style="margin:6px 0"><a style="color:#7dd3fc" href="' + u + '">' + u + '</a></p>'; }).join('');
    } catch (e) {}
    const html = RETRY_HTML.replace('<!--LINKS-->', links);
    return new Response(html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
  })());
});
