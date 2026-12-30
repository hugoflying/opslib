/* OPSLib : service worker. Coquille de l'app en cache, PDF servis depuis le cache (avec Range) pour le hors ligne. */
const V = 'balise-847d58a781', DOCS = 'balise-docs';
const SHELL = ['./', 'index.html', 'app.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png',
  'vendor/pdf.min.js', 'vendor/pdf.worker.min.js'];
// « reload » : jamais une copie périmée du cache du navigateur
const fresh = u => new Request(u, { cache: 'reload' });
// docs.json n'existe que dans la version avec PDF intégrés
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => Promise.all([c.addAll(SHELL.map(fresh)), c.add(fresh('docs.json')).catch(() => {})])).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== V && k !== DOCS).map(k => caches.delete(k)))).then(() => self.clients.claim())));

async function ranged(resp, range) {
  const b = await resp.blob(), m = /bytes=(\d+)-(\d*)/.exec(range || '');
  if (!m) return resp;
  const s = +m[1], e = m[2] ? Math.min(+m[2], b.size - 1) : b.size - 1;
  return new Response(b.slice(s, e + 1), { status: 206, headers: {
    'Content-Type': 'application/pdf', 'Content-Length': String(e - s + 1), 'Content-Range': `bytes ${s}-${e}/${b.size}`, 'Accept-Ranges': 'bytes' } });
}
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin && !/^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) return; // stockage privé : jamais en cache ici
  if (url.origin === location.origin && /\/docs\/[^/]+\.pdf$/i.test(url.pathname)) {
    e.respondWith((async () => {
      const hit = await (await caches.open(DOCS)).match(url.href);
      if (!hit) return fetch(req);
      const r = req.headers.get('range');
      if (!r) return new Response(await hit.blob(), { headers: { 'Content-Type': 'application/pdf', 'Accept-Ranges': 'bytes' } });
      return ranged(hit, r);
    })());
    return;
  }
  // fichiers de l'app : toujours ceux de la version installée, pour ne jamais mélanger deux versions. Polices : cache puis mise à jour
  e.respondWith((async () => {
    const c = await caches.open(V);
    const hit = await c.match(req, { ignoreSearch: url.origin === location.origin });
    if (hit && url.origin === location.origin) return hit;
    const net = fetch(req).then(r => { if (r.ok || r.type === 'opaque') c.put(req, r.clone()); return r; }).catch(() => null);
    if (hit) { e.waitUntil(net); return hit; }
    return (await net) || (req.mode === 'navigate' ? c.match('index.html') : Response.error());
  })());
});
