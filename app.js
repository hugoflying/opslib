/* OPSLib : bibliothèque de manuels PDF, sommaire et lecture par section, lecture par section, hors ligne. */
{
const $ = id => document.getElementById(id);
const pdfjs = window.pdfjsLib;
pdfjs.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
const FONTS = new URL('vendor/standard_fonts/', location.href).href;
const PALETTE = ['#1240e0', '#0f8a7e', '#e11d48', '#6d28d9', '#c2410c', '#0369a1'];
const KNOWN = { FCOM: '#1240e0', FCTM: '#0f8a7e', QRH: '#e11d48', MEL: '#6d28d9', 'C/L': '#c2410c', SOP: '#0369a1' };
/* PDF connus mais sans signets (pages en image) : leur sommaire est décrit ici, reconnu à la taille exacte du fichier.
   Chaque section donne sa page et son cadre [gauche, haut, droite, bas], en fraction de la page. */
const TPL = [
  { size: 212632, pages: 1, short: 'C/L', name: 'Normal Checklist', fit: 620, title: 'NORMAL CHECKLIST - 23 NOV 21', secs: [
    ['Full checklist', 1],
    ['Cockpit preparation', 1, .066, .109, .504, .237, [0.1475, 5]], ['Before start', 1, .066, .2365, .504, .3455, [0.275, 4]], ['After start', 1, .066, .3455, .504, .4545, [0.3835, 4]], ['Taxi', 1, .066, .4545, .504, .6765, [0.4938, 5, 0.6705]], ['Line-up', 1, .066, .6765, .504, .768, [0.7145, 3]],
    ['Departure change', 1, .504, .109, .942, .219, [0.1475, 4], 'opt'], ['Approach', 1, .504, .2185, .942, .3455, [0.2565, 5]], ['Landing', 1, .504, .3455, .942, .479, [0.3835, 1, 0.4725]], ['After landing', 1, .504, .4785, .942, .533, [0.517, 1]], ['Parking', 1, .504, .5325, .942, .642, [0.5705, 4]], ['Securing the aircraft', 1, .504, .641, .942, .751, [0.679, 4]],
    ['Takeoff CG / Trim pos', 1, .066, .78, .942, .968, 0, 'trim']] },
  { size: 7768675, pages: 7, short: 'SOP', name: 'SOP Flow Patterns', fit: 820, photo: true, title: 'A320 FLOW PATTERNS - 09 NOV 21', secs: [
    ['Overhead panel scan', 1, .08, .48, .93, .935], ['Center instrument panel and pedestal scan', 2, .08, .072, .93, .49], ['Cockpit preparation (second part)', 2, .08, .491, .93, .925],
    ['Before start', 3, .13, .078, .83, .498], ['After start', 3, .13, .498, .83, .943], ['Taxi', 4, .13, .088, .83, .513], ['Line-up', 4, .13, .513, .83, .947],
    ['Acceleration', 5, .13, .071, .83, .5185], ['At 10 000 ft AAL (climb)', 5, .13, .5185, .83, .951], ['At 10 000 ft AAL (descent)', 6, .13, .071, .83, .505], ['After landing', 6, .13, .505, .83, .9505],
    ['Go-around acceleration altitude', 7, .13, .075, .78, .552], ['Parking', 7, .13, .552, .78, .9515]] }
];
/* checklist interactive : lignes à cocher, données par la hauteur de la première, leur nombre et le bas de la dernière si elle a des sous-lignes */
const clRows = ([x0, , , , r]) => r && Array.from({ length: r[1] }, (_, k) => { const y = r[0] + (k - .5) * .0186, l = x0 < .3 ? .0765 : .5135; return [l, y + .0003, l + .4185, k === r[1] - 1 && r[2] || y + .0183]; });
const tplOf = d => TPL.find(t => t.size === d.size && t.pages === d.pages);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
// les clés de stockage gardent l'ancien nom (balise) pour ne pas perdre favoris et PDF déjà ajoutés
const ls = (k, d) => { try { const v = localStorage.getItem('balise.' + k); return v ? JSON.parse(v) : d; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem('balise.' + k, JSON.stringify(v)); } catch {} };
const GO = '<svg class="i go" viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>';
const STAR = '<svg class="i" viewBox="0 0 24 24"><path d="m12 3.5 2.6 5.3 5.9.9-4.2 4.1 1 5.8-5.3-2.7-5.3 2.7 1-5.8-4.2-4.1 5.9-.9z"/></svg>';
const BACK = '<svg class="i" viewBox="0 0 24 24"><path d="m15 18-6-6 6-6"/></svg>';
const X = '<svg class="i" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>';

/* ---------- stockage local des PDF ajoutés à la main ---------- */
const idb = (() => {
  let p;
  const open = () => p ||= new Promise((res, rej) => {
    const r = indexedDB.open('balise', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('meta', { keyPath: 'id' }); r.result.createObjectStore('blob'); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  const tx = async (st, mode, fn) => {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction(st, mode), r = fn(t.objectStore(st));
      t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    });
  };
  return {
    all: () => tx('meta', 'readonly', s => s.getAll()),
    put: m => tx('meta', 'readwrite', s => s.put(m)),
    putBlob: (id, b) => tx('blob', 'readwrite', s => s.put(b, id)),
    getBlob: id => tx('blob', 'readonly', s => s.get(id)),
    del: async id => { await tx('meta', 'readwrite', s => s.delete(id)); await tx('blob', 'readwrite', s => s.delete(id)); }
  };
})();

/* ---------- modèle : arbre des signets ---------- */
let docs = [];
const byId = id => docs.find(d => d.id === id);
function kids(d, i) {
  const out = []; let j = i + 1; const stop = i < 0 ? d.nodes.length : d.end[i];
  while (j < stop) { out.push(j); j = d.end[j]; }
  return out;
}
const isDir = (d, i) => i < 0 || d.end[i] > i + 1;
/* le PDF mélange titres en capitales et en minuscules : on uniformise l'affichage.
   Les procédures anormales restent en capitales, ce sont les libellés ECAM. Les sigles sont reconnus d'après les autres titres du manuel. */
const SMALL = /^(a|an|and|at|by|for|from|in|of|on|or|the|to|with)$/i;
const PLAIN = /^(new|names?|scan|raw)$/i; // mots courts pris à tort pour des sigles
function evenCase(d) {
  const caps = t => /[A-Z]{2}/.test(t) && !/[a-z]{2}/.test(t), W = /[A-Za-z][A-Za-z0-9]*/g, low = new Map(), up = new Map();
  for (const [, t] of d.nodes) if (!caps(t)) for (const w of t.match(W) || []) { const m = /[a-z]/.test(w) ? low : up, k = w.toUpperCase(); m.set(k, (m.get(k) || 0) + 1); }
  const word = (w, first) => {
    if (/\d/.test(w) || (w.length === 1 && w !== 'A')) return w;
    if (SMALL.test(w)) return first ? w[0] + w.slice(1).toLowerCase() : w.toLowerCase();
    const l = low.get(w) || 0, u = up.get(w) || 0;
    return PLAIN.test(w) || l > u || (!l && !u && w.length > 5) ? w[0] + w.slice(1).toLowerCase() : w;
  };
  d.nodes.forEach((x, i) => {
    if (i === 0 || !caps(x[1])) return;
    for (let p = i; p >= 0; p = d.parent[p]) if (/abnormal|^mel entries/i.test(d.nodes[p][1])) return;
    const [c, t] = splitCode(x[1]); let first = true;
    const n = t.replace(W, w => { const v = word(w, first); first = false; return v; });
    x[1] = c ? c + ' ' + n : n;
  });
}
function prep(d) {
  const t = !d.nodes.length && tplOf(d);
  if (t) { Object.assign(d, { short: t.short, name: t.name, photo: t.photo, fit: t.fit, tpl: true, cl: t.short === 'C/L' }); d.nodes = [[0, t.title, 1], ...t.secs.map(([n, p, ...box]) => [1, n, p, box.length ? box.slice(0, 4) : null, box[5] === 'trim' ? [] : clRows(box), box[5]])]; }
  const N = d.nodes, n = N.length;
  d.parent = new Int32Array(n).fill(-1); d.end = new Int32Array(n);
  const stack = [];
  for (let i = 0; i < n; i++) {
    while (stack.length && N[stack[stack.length - 1]][0] >= N[i][0]) d.end[stack.pop()] = i;
    if (stack.length) d.parent[i] = stack[stack.length - 1];
    stack.push(i);
  }
  while (stack.length) d.end[stack.pop()] = n;
  evenCase(d);
  d.norm = N.map(x => norm(x[1]));
  d.secs = N.map((x, i) => [x[2], i]).filter(x => x[0]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  d.leaves = []; for (let i = 0; i < n; i++) if (N[i][2] && !isDir(d, i)) d.leaves.push(i);
  // « sommet » : on saute la chaîne de racines à enfant unique (« FCOM - 23 NOV 21 » › …)
  d.top = -1; let k = kids(d, -1);
  while (k.length === 1 && isDir(d, k[0])) { d.top = k[0]; k = kids(d, k[0]); }
  d.aboveTop = new Set(); for (let p = d.top; p >= 0; p = d.parent[p]) d.aboveTop.add(p);
  return d;
}
const parentOf = (d, i) => (i < 0 || d.aboveTop.has(i) || d.parent[i] < 0) ? d.top : d.parent[i];
function ancestors(d, i) { const a = []; for (let p = d.parent[i]; p >= 0 && !d.aboveTop.has(p); p = d.parent[p]) a.unshift(p); return a; }
function pathText(d, i) { return ancestors(d, i).map(a => d.nodes[a][1]).join(' › '); }
function sectionAt(d, page) {
  const s = d.secs; let lo = 0, hi = s.length - 1, r = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (s[m][0] <= page) { r = m; lo = m + 1; } else hi = m - 1; }
  return r < 0 ? -1 : s[r][1];
}
function splitCode(t) {
  const m = /^(\[[^\]]{1,12}\]|\d{2}(?:[-_][0-9A-Z]{2,5}){0,3}(?:\([A-Z]\))*)\s+(.+)$/.exec(t);
  return m ? [m[1], m[2]] : ['', t];
}
// un repère entre crochets ([QRH], [MEM]…) devient une étiquette après le titre, un numéro reste devant
const titleHTML = t => { const [c, r] = splitCode(t), tag = c?.[0] === '[', s = `<span class="t">${esc(r)}</span>`; return !c ? s : tag ? `${s}<span class="tag">${esc(c.slice(1, -1))}</span>` : `<span class="code">${esc(c)}</span>${s}`; };
const numOf = t => { const c = splitCode(t)[0]; return c && c[0] !== '[' ? c : ''; };
function shortOf(name) {
  if (/normal[ _-]*check[ _-]*list/i.test(name)) return 'C/L';
  const m = /(FCOM|FCTM|QRH|MEL|CDL|AFM|OM[ -_]?[A-D]|SOP)/i.exec(name);
  return m ? m[1].toUpperCase().replace(/[ _]/, '-') : name.replace(/\.pdf$/i, '').slice(0, 6).toUpperCase();
}

async function loadDocs() {
  docs = [];
  try { const r = await fetch('docs.json', { cache: 'no-cache' }); if (r.ok) (await r.json()).docs.forEach(d => docs.push(prep({ ...d, src: 'bundle' }))); } catch {}
  try { (await idb.all()).sort((a, b) => a.added - b.added).forEach(d => { if (!byId(d.id)) docs.push(prep({ ...d, src: 'local' })); }); } catch {}
  sortDocs(); renderLib(); renderTabs(); resume(); cacheBundled(); syncRemote(ls('rcode', null));
}

/* ---------- import d'un PDF ---------- */
async function flatten(pdf, items, depth, out, onStep) {
  for (const it of items || []) {
    let p = null;
    try {
      let dest = it.dest;
      if (typeof dest === 'string') dest = await pdf.getDestination(dest);
      if (Array.isArray(dest)) p = typeof dest[0] === 'number' ? dest[0] + 1 : (await pdf.getPageIndex(dest[0])) + 1;
    } catch {}
    out.push([depth, (it.title || '').trim(), p]); onStep(out.length);
    await flatten(pdf, it.items, depth + 1, out, onStep);
  }
  return out;
}
/* lit un PDF local par morceaux : un manuel de 100 Mo n'est jamais chargé en entier en mémoire */
function openBlob(blob) {
  const t = new pdfjs.PDFDataRangeTransport(blob.size, null);
  t.requestDataRange = (a, b) => blob.slice(a, b).arrayBuffer().then(x => t.onDataRange(a, new Uint8Array(x)));
  return pdfjs.getDocument({ range: t, rangeChunkSize: 1 << 19, disableAutoFetch: true, disableStream: true, standardFontDataUrl: FONTS }).promise;
}
async function importFiles(files) {
  navigator.storage?.persist?.().catch(() => {}); // demande au navigateur de ne pas effacer les PDF
  for (const f of files) {
    if (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') { toast(`${f.name} n'est pas un PDF`); continue; }
    progress(`Lecture de ${f.name}…`, 0);
    try {
      const pdf = await openBlob(f);
      const ol = await pdf.getOutline();
      let total = 0; (function c(a) { for (const x of a || []) { total++; c(x.items); } })(ol);
      const nodes = await flatten(pdf, ol, 0, [], k => progress(`Lecture des signets de ${f.name} : ${k} / ${total}`, k / Math.max(total, 1)));
      const short = (!nodes.length && tplOf({ size: f.size, pages: pdf.numPages })?.short) || shortOf(f.name), used = docs.map(d => d.color);
      const meta = { id: 'l' + Date.now().toString(36), short, name: f.name.replace(/\.pdf$/i, ''), color: KNOWN[short] && !used.includes(KNOWN[short]) ? KNOWN[short] : PALETTE.find(c => !used.includes(c)) || PALETTE[docs.length % PALETTE.length], size: f.size, pages: pdf.numPages, nodes, added: Date.now() };
      let saved = true;
      try { await idb.putBlob(meta.id, f); await idb.put(meta); } catch { saved = false; }
      const d = prep({ ...meta, src: 'local', blob: saved ? null : f });
      docs.push(d); opened.set(d.id, pdf);
      toast(d.tpl ? `${short} ajouté : ${d.nodes.length - 1} sections` : nodes.length ? `${short} ajouté : ${nodes.length} signets` : `${short} ajouté, mais ce PDF n'a pas de signets`);
      if (!saved) setTimeout(() => toast('Stockage indisponible ici : le PDF devra être rechargé la prochaine fois'), 2800);
    } catch (e) { toast(`Impossible de lire ${f.name}`); console.error(e); }
  }
  progress(null); renderLib(); renderTabs();
}
function progress(t, f) {
  $('prog').classList.toggle('hide', !t);
  if (t) { $('progt').textContent = t; $('progb').style.width = Math.round((f || 0) * 100) + '%'; }
}

/* ---------- manuels par défaut : stockage privé, protégé par un code tapé une fois par appareil ----------
   Ni le code ni l'adresse du stockage ne sont lisibles ici : REMOTE est l'adresse chiffrée avec le code. Les PDF sont téléchargés par morceaux puis gardés sur l'appareil comme ceux ajoutés à la main. */
const REMOTE = '7kpuhnMHtdK/xbR7Se0v9oZ5l2TRLJA8UmorduRmwvc8+lm+uRxxwmr/4nY0gvG3EzOj+YfF9WPw9GYzOsGyH4FTQGXTprL47jm7GebnoMTpNIe0AUtDErlbPww=';
const remote = { on: false, err: '' }, PART = 8 << 20;
let rurl = null;
const bad = () => Object.assign(new Error('code'), { code: 1 });
async function openUrl(code) {
  const b = Uint8Array.from(atob(REMOTE), c => c.charCodeAt(0)), raw = new TextEncoder().encode(code.toUpperCase().replace(/[^A-Z0-9]/g, ''));
  try {
    const k = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', iterations: 600000, salt: b.slice(0, 16) }, await crypto.subtle.importKey('raw', raw, 'PBKDF2', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(16, 28) }, k, b.slice(28)));
  } catch { throw bad(); }
}
async function rget(key, code, range) {
  for (let k = 0; ; k++) {
    try {
      const r = await fetch(rurl + '/' + key, { headers: { 'X-Code': code, ...(range ? { Range: range } : {}) }, cache: 'no-store' });
      if (r.status === 401) throw bad();
      if (!r.ok) throw new Error(r.status); return range ? await r.blob() : await r.json();
    } catch (e) { if (e.code || k > 2) throw e; await new Promise(z => setTimeout(z, 800 * 2 ** k)); }
  }
}
async function syncRemote(code, asked) {
  if (!REMOTE || remote.on || !code || docs.some(d => d.src === 'bundle')) return;
  remote.on = true; remote.err = ''; let lock;
  try {
    rurl = await openUrl(code);
    const list = (await rget('manifest.json', code)).docs, skip = asked ? [] : ls('rskip', []);
    lsSet('rcode', code); lsSet('rsizes', list.map(m => m.size)); if (asked) lsSet('rskip', []);
    const todo = list.filter(m => !skip.includes(m.id) && !skip.includes(m.size) && !docs.some(d => d.id === m.id ? d.v === m.v : d.size === m.size && d.pages === m.pages)), total = todo.reduce((a, m) => a + m.size, 0);
    if (todo.length) { navigator.storage?.persist?.().catch(() => {}); lock = await navigator.wakeLock?.request('screen').catch(() => null); }
    let done = 0; renderLib();
    for (const m of todo) {
      const parts = [];
      for (let a = 0; a < m.size; a += PART) {
        progress(`Téléchargement de ${m.short} : ${Math.round((done + a) / 1e6)} / ${Math.round(total / 1e6)} Mo`, (done + a) / total);
        const b = await rget(m.key, code, `bytes=${a}-${Math.min(m.size, a + PART) - 1}`); if (b.size !== Math.min(PART, m.size - a)) throw new Error('taille'); parts.push(b);
      }
      const { key, ...meta } = m; meta.added = Date.now();
      await idb.putBlob(m.id, new Blob(parts, { type: 'application/pdf' })); await idb.put(meta);
      done += m.size; opened.get(m.id)?.destroy(); opened.delete(m.id);
      const k = docs.findIndex(d => d.id === m.id), d = prep({ ...structuredClone(meta), src: 'local' });
      if (k < 0) docs.push(d); else docs[k] = d;
      sortDocs(); renderLib(); if (V.d?.id !== m.id) renderTabs();
    }
    if (todo.length) toast('Manuels prêts, même sans réseau'); else if (asked) toast('Tous les manuels sont déjà là');
  } catch (e) {
    remote.err = e.code ? 'Code incorrect' : navigator.onLine === false ? 'Pas de réseau' : e.name === 'QuotaExceededError' ? 'Plus assez de place sur cet appareil' : 'Téléchargement interrompu, réessayez';
    if (e.code) lsSet('rcode', null); if (asked || !e.code) console.warn(e);
  }
  remote.on = false; progress(null); lock?.release().catch(() => {}); renderLib(); applyUpdate();
}
const hasRemote = () => REMOTE && !remote.on && !docs.some(d => d.src === 'bundle') && (!ls('rcode', null) || remote.err || ls('rskip', []).length);
function renderRemote() {
  const e = $('rem'), show = hasRemote(), code = ls('rcode', null); e.classList.toggle('hide', !show); if (!show) return;
  if (document.activeElement === $('rc') && !remote.err) return;
  const gone = ls('rskip', []).length, sm = code && !remote.err; e.classList.toggle('sm', !!sm); if (sm) $('mansw').after(e); else $('mansw').before(e);
  e.innerHTML = `<b>${sm ? (gone > 1 ? gone + ' manuels par défaut retirés' : '1 manuel par défaut retiré') : code ? 'Manuels par défaut' : 'Télécharger les manuels par défaut'}</b><form id="rf">${code ? '' : '<input id="rc" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Code d\'accès" aria-label="Code d\'accès">'}<button class="go">${sm ? 'Remettre' : code ? 'Reprendre' : 'Télécharger'}</button></form>${remote.err ? `<p role="alert">${esc(remote.err)}</p>` : ''}`;
  $('rf').onsubmit = ev => { ev.preventDefault(); const c = code || $('rc').value.trim(); if (c) { document.activeElement?.blur(); syncRemote(c, true); renderRemote(); } };
}

/* ---------- PDF intégrés : cache hors ligne ---------- */
const offline = {};
async function cacheBundled() {
  if (!('caches' in window)) return;
  try {
    const c = await caches.open('balise-docs');
    for (const d of docs.filter(d => d.src === 'bundle')) {
      const url = new URL(d.file, location.href).href;
      if (await c.match(url)) { offline[d.id] = 'ok'; continue; }
      offline[d.id] = 'dl'; renderLib();
      try { const r = await fetch(url); if (!r.ok) throw 0; await c.put(url, r); offline[d.id] = 'ok'; } catch { offline[d.id] = 'err'; }
      renderLib();
    }
    renderLib();
  } catch {}
  try { navigator.storage?.persist?.(); } catch {}
}

/* ---------- accueil ---------- */
const SKIP = /^(front matter|preliminary pages|back-cover)/i;
const FULL = { FCOM: 'Flight Crew Operating Manual', FCTM: 'Flight Crew Techniques Manual', QRH: 'Quick Reference Handbook', MEL: 'Minimum Equipment List' };
const revOf = d => (/\d{1,2} [A-Z]{3} \d{2,4}/.exec(d.nodes[0]?.[1] || '') || [''])[0];
const nameOf = d => FULL[d.short] || d.name;
/* ordre des manuels choisi par l'utilisateur ; un manuel jamais déplacé reste à la fin */
function sortDocs() { const o = ls('order', []), at = d => { const k = o.indexOf(d.id); return k < 0 ? 1e6 : k; }; docs = docs.map((d, k) => [d, k]).sort((a, b) => at(a[0]) - at(b[0]) || a[1] - b[1]).map(x => x[0]); }
function moveDoc(ids) { lsSet('order', ids); sortDocs(); renderLib(); renderTabs(); }
/* glisser pour réorganiser : tout de suite à la souris, après un appui long au doigt pour laisser défiler la page */
function sortable(box, item) {
  let it = null, on = false, x0 = 0, y0 = 0, timer = 0;
  const id = e => (e.dataset.folder ? e : e.querySelector('[data-folder]')).dataset.folder, all = () => [...box.querySelectorAll(item)];
  const start = () => { on = true; it.classList.add('drag'); navigator.vibrate?.(15); };
  const place = (x, y) => { it.style.transform = ''; const r = it.getBoundingClientRect(); it.style.transform = `translate(${x - r.left - it._dx}px,${y - r.top - it._dy}px)`; };
  const move = e => {
    if (!it || e.pointerId !== it._id) return;
    if (!on) { if (Math.hypot(e.clientX - x0, e.clientY - y0) < 7) return; if (e.pointerType === 'mouse') start(); else return end(); }
    const o = document.elementFromPoint(e.clientX, e.clientY)?.closest(item);
    if (o && o !== it && box.contains(o)) { const L = all(); o[L.indexOf(it) < L.indexOf(o) ? 'after' : 'before'](it); }
    place(e.clientX, e.clientY);
  };
  const end = e => {
    clearTimeout(timer); timer = 0; removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end);
    const was = on, el = it; on = false; it = null; if (!was) return;
    el.classList.remove('drag'); el.style.transform = '';
    // le relâchement ne doit pas ouvrir le manuel
    const stop = c => { c.stopPropagation(); c.preventDefault(); }; addEventListener('click', stop, { capture: true, once: true });
    const ids = all().map(id); setTimeout(() => { removeEventListener('click', stop, true); moveDoc(ids); }, 0);
  };
  box.addEventListener('pointerdown', e => {
    const t = e.target.closest(item); if (!t || it || e.button || e.target.closest('[data-del]') || docs.length < 2) return;
    it = t; x0 = e.clientX; y0 = e.clientY; const r = t.getBoundingClientRect(); t._dx = x0 - r.left; t._dy = y0 - r.top; t._id = e.pointerId;
    if (e.pointerType !== 'mouse') timer = setTimeout(start, 350);
    addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end);
  });
  box.addEventListener('touchmove', e => { if (on) e.preventDefault(); }, { passive: false });
  box.addEventListener('contextmenu', e => { if (on || timer) e.preventDefault(); });
  box.addEventListener('dragstart', e => e.preventDefault());
  // au clavier : Maj + flèches sur un manuel
  box.addEventListener('keydown', e => {
    const k = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key], t = e.target.closest('[data-folder]'); if (!k || !e.shiftKey || !t) return;
    e.preventDefault(); const L = docs.map(d => d.id), a = L.indexOf(t.dataset.folder), b = a + k; if (b < 0 || b >= L.length) return;
    [L[a], L[b]] = [L[b], L[a]]; moveDoc(L); box.querySelector(`[data-folder="${t.dataset.folder}"]`)?.focus();
  });
}
function renderLib() {
  const off = { dl: 'Mise en cache…', err: 'Pas encore hors ligne' };
  $('mansw').className = docs.length ? '' : 'none';
  $('mans').innerHTML = docs.map(d => `<div class="man" style="--c:${esc(d.color)}"><button class="hd" data-folder="${esc(d.id)}" data-i="${d.top}"><b>${esc(d.short)}</b><span>${esc(nameOf(d))}</span>
    <small>${esc([revOf(d) && 'Révision du ' + revOf(d), off[offline[d.id]]].filter(Boolean).join(' · ') || d.pages + ' pages')}</small></button>
    ${d.src === 'local' ? `<button class="del" data-del="${esc(d.id)}" aria-label="Retirer ${esc(d.short)}">${X}</button>` : ''}</div>`).join('');
  renderRemote();
  $('addb').textContent = docs.length ? 'Ajouter un PDF' : 'Ajouter vos manuels PDF, ou les glisser ici';
}
function renderTabs() {
  const on = $('view').classList.contains('hide') ? null : V.d?.id;
  $('mt').innerHTML = docs.map(d => `<button data-folder="${esc(d.id)}" style="--c:${esc(d.color)}" aria-current="${on === d.id}" aria-label="${esc(nameOf(d))}"><b>${esc(d.short)}</b></button>`).join('');
  $('home').setAttribute('aria-current', !on);
}
function rowHTML(e) {
  const d = byId(e.doc); if (!d) return '';
  return `<button class="row" data-sec="${esc(e.doc)}" data-i="${e.i}" style="--c:${esc(d.color)}"><span class="tg">${esc(d.short)}</span><span class="tx">${esc(d.nodes[e.i]?.[1] ?? e.t)}<small>${esc(e.path || '')}</small></span></button>`;
}
function remember(d, i) {
  const r = ls('recent', []).filter(x => !(x.doc === d.id && x.i === i));
  r.unshift({ doc: d.id, i, p: d.nodes[i][2], t: d.nodes[i][1], path: pathText(d, i) }); lsSet('recent', r.slice(0, 15));
}

/* ---------- recherche ---------- */
let scope = 'all', hits = [], sel = 0;
function search(q, only) {
  const toks = norm(q).split(/\s+/).filter(Boolean); if (!toks.length) return [];
  const out = [];
  for (const d of docs) {
    if (only ? only !== d.id : scope !== 'all' && scope !== d.id) continue;
    for (let i = 0; i < d.nodes.length; i++) {
      if (!d.nodes[i][2] || d.aboveTop.has(i)) continue;
      const t = d.norm[i]; let s = 0;
      if (toks.every(k => t.includes(k))) s = 3 + (t.startsWith(toks[0]) ? 1 : 0) + (t === toks.join(' ') ? 2 : 0) + (isDir(d, i) ? 0 : .5);
      else {
        let path = t; for (let p = d.parent[i]; p > 0; p = d.parent[p]) path += ' ' + d.norm[p];
        if (toks.every(k => path.includes(k)) && toks.some(k => t.includes(k))) s = 1;
      }
      if (s) out.push({ d, i, s });
    }
  }
  return out.sort((a, b) => b.s - a.s).slice(0, 200);
}
function hl(text, q) {
  const toks = norm(q).split(/\s+/).filter(Boolean), n = norm(text), mark = new Array(text.length).fill(false);
  for (const k of toks) { let j = n.indexOf(k); while (j >= 0) { for (let x = j; x < j + k.length; x++) mark[x] = true; j = n.indexOf(k, j + 1); } }
  let s = '', on = false;
  for (let x = 0; x < text.length; x++) { if (mark[x] !== on) { s += on ? '</mark>' : '<mark>'; on = mark[x]; } s += esc(text[x]); }
  return s + (on ? '</mark>' : '');
}
function openPal() { $('pal').classList.remove('hide'); $('q').focus(); $('q').select(); renderRes(); }
function closePal() { $('pal').classList.add('hide'); $('q').blur(); }
function renderRes() {
  const q = $('q').value.trim(); hits = search(q); sel = 0;
  $('chips').innerHTML = [{ id: 'all', short: 'Tous' }, ...docs].map(d => `<button class="chip" data-scope="${esc(d.id)}" aria-pressed="${scope === d.id}">${esc(d.short)}</button>`).join('');
  $('res').innerHTML = !q ? ls('recent', []).slice(0, 6).map(rowHTML).join('') : hits.map((h, k) => `<button class="row${k ? '' : ' on'}" data-hit="${k}" style="--c:${esc(h.d.color)}"><span class="tg">${esc(h.d.short)}</span><span class="tx"><span>${hl(h.d.nodes[h.i][1], q)}</span><small>${esc(pathText(h.d, h.i))}</small></span></button>`).join('')
    || `<div class="empty">${docs.length ? 'Aucune section ne correspond.' : 'Ajoutez d\'abord un manuel.'}</div>`;
  $('res').scrollTop = 0;
}
function moveSel(k) {
  const rows = $('res').querySelectorAll('[data-hit]'); if (!rows.length) return;
  rows[sel]?.classList.remove('on'); sel = (sel + k + rows.length) % rows.length;
  rows[sel].classList.add('on'); rows[sel].scrollIntoView({ block: 'nearest' });
}
function pickHit(k) { const h = hits[k]; if (h) { closePal(); openNode(h.d, h.i); } }
// un dossier qui ne mène qu'à une seule section n'est pas une étape utile : on l'ouvre directement
const single = (d, i) => { if (i < 0 || !isDir(d, i)) return false; const k = kids(d, i); return k.length === 1 && (!isDir(d, k[0]) || single(d, k[0])); };
function openNode(d, i) { while (single(d, i)) i = kids(d, i)[0]; isDir(d, i) ? openFolder(d.id, i) : openSection(d.id, i); }
const chapters = d => kids(d, d.top).filter(i => !SKIP.test(d.nodes[i][1]) && isDir(d, i));
const trail = (d, i) => ancestors(d, i).filter(a => !single(d, a));
const upOf = (d, i) => trail(d, i).pop() ?? d.top;
const size = (d, i) => d.leaves.filter(x => x >= i && x < d.end[i]).length;
/* ouvre un manuel là où on l'a laissé, sinon sur son plus gros chapitre */
function openManual(d) {
  const c = chapters(d), last = ls('chap', {})[d.id];
  openFolder(d.id, last > d.top && last < d.nodes.length && isDir(d, last) ? last : c.length > 1 ? [...c].sort((a, b) => size(d, b) - size(d, a))[0] : d.top);
}
/* place d'un signet dans l'écran : chapitre (onglet) > partie (2e rangée, s'il y en a) > liste de gauche > volet de droite */
function place(d, i) {
  const path = i < 0 || i === d.top ? [] : [...ancestors(d, i), i], tabs = chapters(d);
  const skip = k => SKIP.test(d.nodes[k][1]), main = f => kids(d, f).filter(k => !skip(k)), pre = f => kids(d, f).filter(skip);
  let list = d.top, n = 0, parts = [], rest = [];
  if (tabs.length > 1) { if (tabs.includes(path[0])) list = path[n++]; else list = tabs[0]; if (list === tabs[0]) rest = pre(d.top); }
  const root = list, m = main(root);
  if (n === path.length || path[n] > root) if (m.length > 1 && m.length <= 6 && m.every(k => isDir(d, k)) && m.some(k => main(k).filter(x => isDir(d, x)).length > 2)) {
    parts = m; rest = [...pre(root), ...rest]; list = m.includes(path[n]) ? path[n++] : m[0];
  }
  return { tabs, root, parts, list, sel: path[n] ?? -1, items: main(list), rest: [...pre(list), ...rest] };
}

/* ---------- état du lecteur ---------- */
const opened = new Map();
const V = { d: null, pdf: null, mode: '', sec: -1, a: 1, b: 1, y0: 0, y1: null, whole: false, base: { w: 595, h: 842 }, orig: ls('orig', false), dual: ls('dual2', false), zoom: ls('zoom', 1), scale: 1, page: 1, els: [], live: new Map(), token: 0 };
let hist = [], hpos = 0;

async function getPdf(d) {
  if (opened.has(d.id)) return opened.get(d.id);
  let pdf;
  if (d.src === 'bundle') pdf = await pdfjs.getDocument({ url: d.file, rangeChunkSize: 1 << 20, standardFontDataUrl: FONTS }).promise;
  else { const b = d.blob || await idb.getBlob(d.id).catch(() => null); if (!b) throw new Error('missing'); pdf = await openBlob(b); }
  opened.set(d.id, pdf);
  if (opened.size > 3) { const [k, old] = opened.entries().next().value; if (k !== d.id) { old.destroy(); opened.delete(k); } }
  return pdf;
}
const here = () => ({ id: V.d.id, mode: V.mode, i: V.sec, p: V.page, whole: V.whole });
function pushHist() { if (V.d && V.mode) { hist = hist.slice(0, hpos); hist.push(here()); hpos = hist.length; } }
function histMove(k) {
  if (!V.d) return;
  if (hpos === hist.length) { if (k > 0 || !hist.length) return; hist.push(here()); } else hist[hpos] = here();
  const t = hpos + k; if (t < 0 || t >= hist.length) return;
  hpos = t; const h = hist[t];
  if (h.mode === 'folder') openFolder(h.id, h.i, true); else if (h.mode === 'favs') openFavs(h.id, true); else openSection(h.id, h.i, h.p, { noHist: true, whole: h.whole });
}
function enter(d, i, mode) {
  V.token++; V.mode = mode; V.sec = i;
  if (V.d !== d) { V.d = d; V.pdf = null; V.els = []; applyTheme(); }
  $('view').style.setProperty('--c', d.color);
  $('lib').classList.add('hide'); $('view').classList.remove('hide');
  $('chap').classList.toggle('hide', mode === 'read'); $('pages').classList.toggle('hide', mode !== 'read');
  $('doc').classList.toggle('read', mode === 'read');
  $('menu').classList.add('hide'); $('view').classList.remove('drawer');
  $('view').classList.toggle('clv', !!d.cl); $('view').classList.toggle('nav', mode !== 'read'); $('view').classList.toggle('solo', mode === 'favs');
  renderSide(); head(); renderTabs();
}

/* ---------- parcourir : liste à gauche, contenu du signet choisi à droite ---------- */
function openFolder(id, i, noHist) {
  const d = byId(id); if (!d) return;
  if (!noHist) pushHist();
  stopRender(); V.whole = false;
  const P = place(d, i), picked = P.sel >= 0;
  // sur grand écran, le volet de droite n'est jamais vide
  const sel = picked ? P.sel : P.items.find(k => isDir(d, k) && !single(d, k)) ?? -1;
  if (i !== d.top) { const c = ls('chap', {}); c[d.id] = i; lsSet('chap', c); }
  enter(d, i, 'folder');
  // rien à choisir à gauche : la liste prend tout l'écran
  const solo = sel < 0 && P.items.length > 0;
  $('view').classList.toggle('picked', picked); $('view').classList.toggle('solo', solo);
  renderTop(d, P);
  const item = k => `<button class="ent${k === sel ? ' cur' : ''}${k === sel && !picked ? ' auto' : ''}" data-pick="${k}">${titleHTML(d.nodes[k][1])}</button>`;
  const keep = $('sl').dataset.of === d.id + P.list ? $('sl').scrollTop : 0;
  $('sl').innerHTML = P.items.map(item).join('') + (P.rest.length ? `<details><summary>Pages préliminaires</summary>${P.rest.map(item).join('')}</details>` : '') + (P.items.length || P.rest.length ? '' : '<p class="empty">Ce PDF ne contient pas de signets.</p><button class="ent" data-readall>Lire le document</button>');
  $('sl').style.setProperty('--cw', Math.max(0, ...P.items.map(k => numOf(d.nodes[k][1]).length)) + 'ch');
  $('sl').dataset.of = d.id + P.list; $('sl').scrollTop = keep; showCur();
  renderPane(d, solo ? P.list : sel, P, i, solo);
}
/* onglets du manuel : ses favoris d'abord, puis ses chapitres. Sans P, on est sur les favoris */
function renderTop(d, P) {
  const tab = (k, on, t) => `<button data-node="${k}" aria-current="${k === on}">${esc(t || d.nodes[k][1])}</button>`, n = favsOf(d).length;
  const tabs = P ? P.tabs : chapters(d);
  const at = [$('tabs').scrollLeft, $('parts').scrollLeft];
  $('tabs').innerHTML = `<button class="fv" data-favs aria-current="${!P}" aria-label="Favoris">${STAR}<span>Favoris</span>${n ? `<span class="n">${n}</span>` : ''}</button>`
    + (tabs.length > 1 ? tabs.map(k => tab(k, P?.root)).join('') : tab(d.top, P ? d.top : -1, 'Sommaire'));
  $('parts').innerHTML = P ? P.parts.map(k => tab(k, P.list)).join('') : '';
  // la barre ne bouge que si l'onglet choisi n'est pas entièrement visible
  [$('tabs'), $('parts')].forEach((e, k) => {
    e.scrollLeft = at[k];
    const c = e.querySelector('[aria-current=true]'), f = e.querySelector('.fv'); if (!c || c === f) return;
    const b = e.getBoundingClientRect(), r = c.getBoundingClientRect(), left = b.left + 8 + (f ? f.offsetWidth : 0), right = b.right - 8;
    if (r.left < left) e.scrollLeft -= left - r.left; else if (r.right > right) e.scrollLeft += Math.min(r.right - right, r.left - left);
  });
}
/* ---------- favoris du manuel, dans l'ordre du manuel ---------- */
const favsOf = d => ls('favs', []).filter(f => f.doc === d.id && d.nodes[f.i]).sort((a, b) => a.i - b.i);
const favSet = d => new Set(favsOf(d).map(f => f.i));
// un dossier qui ne contient qu'une section compte comme cette section
const target1 = (d, k) => { while (single(d, k)) k = kids(d, k)[0]; return k; };
const FAVM = `<span class="fm" title="Favori">${STAR}</span>`;
function setFav(d, i) {
  let f = ls('favs', []); const has = x => x.doc === d.id && x.i === i, on = !f.some(has);
  if (on) f.unshift({ doc: d.id, i, p: d.nodes[i][2], t: d.nodes[i][1], path: pathText(d, i) }); else f = f.filter(x => !has(x));
  lsSet('favs', f); toast(on ? `Ajouté aux favoris ${d.short}` : `Retiré des favoris ${d.short}`); return on;
}
function openFavs(id, noHist) {
  const d = byId(id); if (!d) return;
  if (!noHist && V.mode !== 'favs') pushHist();
  stopRender(); V.whole = false; enter(d, -1, 'favs'); renderTop(d);
  $('chap').innerHTML = `<div class="in"><header><h1>Favoris ${esc(d.short)}</h1></header>` + (favsOf(d).map(f => `<div class="fav"><button class="row" data-node="${f.i}"><span class="tx"><span class="tl">${titleHTML(d.nodes[f.i][1])}</span><small>${esc(pathText(d, f.i))}</small></span></button><button class="st1" data-star="${f.i}" aria-pressed="true" aria-label="Favori">${STAR}</button></div>`).join('').replace(/^(?=.)/, '<div class="flat">') || `<p class="empty">Aucun favori dans ce manuel. Ouvrez une section et touchez l'étoile en haut pour la garder ici.</p>`) + '</div>';
  $('chap').scrollTop = 0;
}
function renderPane(d, sel, P, target, solo) {
  if (d.cl) return clMenu(d);
  const T = k => d.nodes[k][1], leaf = k => !isDir(d, k) || single(d, k), pre = k => SKIP.test(T(k));
  const favs = favSet(d);
  const row = (k, title) => { const i = target1(d, k), on = favs.has(i);
    return `<div class="rw"><button class="row" data-node="${k}">${title || titleHTML(T(k))}</button><button class="st1" data-star="${i}" aria-pressed="${on}" aria-label="Favori" title="Favori">${STAR}</button></div>`; };
  const total = sel < 0 ? 0 : size(d, sel), K = sel < 0 ? [] : solo ? [...P.items, ...P.rest] : isDir(d, sel) ? kids(d, sel) : [sel], main = K.filter(k => !pre(k)), pref = ls('fold', null), fold = pref ?? (total > 60 && main.length > 3);
  // chaque sous-chapitre : son titre à gauche, ses sections à droite
  const body = f => kids(d, f).map(k => leaf(k) ? row(k) : `<div class="sub" data-g="${k}"><h3>${titleHTML(T(k))}</h3>${body(k)}</div>`).join('');
  const group = (k, head, html, shut) => `<section class="g${shut ? ' shut' : ''}" data-g="${k}"><div class="gh">${head}</div><div class="gb">${html}</div></section>`;
  let html = '', run = [];
  const flush = () => { if (run.length) html += group('', '', run.map(k => row(k)).join('')); run = []; };
  const plain = main.every(k => leaf(k) && !numOf(T(k)));
  if (plain) html = `<div class="flat">${main.map(k => row(k)).join('')}</div>`;
  else {
    for (const k of main) {
      const num = numOf(T(k));
      if (!leaf(k)) {
        const shut = fold && k !== target && !(target > k && target < d.end[k]);
        flush(); html += group(k, `<button data-fold aria-expanded="${!shut}">${titleHTML(T(k))}</button>`,
          `<button class="row pv" data-fold><span class="t">${esc(kids(d, k).map(x => splitCode(T(x))[1]).join(', '))}</span><span class="n">${size(d, k)}</span></button>` + body(k), shut);
      } else if (num) { flush(); html += group(k, `<span class="code">${esc(num)}</span>`, row(k, `<span class="t">${esc(splitCode(T(k))[1])}</span>`)); }
      else run.push(k);
    }
    flush();
  }
  const pr = K.filter(pre); if (pr.length) html += `<div class="prel">${pr.map(k => leaf(k) ? row(k) : body(k)).join('')}</div>`;
  $('chap').innerHTML = sel < 0 ? '' : `<div class="in">${solo ? '' : `<button class="up" data-node="${P.list}">${BACK}${esc(P.list === d.top ? d.short : T(P.list))}</button>`}
    <header><h1>${d.tpl && sel === d.top ? esc(d.name) : titleHTML(T(sel))}</h1>${isDir(d, sel) && sel !== d.top ? `<button class="all" data-readall="${sel}">Lire tout à la suite</button>` : ''}${main.some(k => !leaf(k)) ? '<button class="all alt" id="foldall"></button>' : ''}</header>${html}</div>`;
  foldLabel(); $('chap').scrollTop = 0;
  if (target !== sel) $('chap').querySelector(`[data-g="${target}"]`)?.scrollIntoView();
}
/* tout réduire ou tout déplier : le choix est gardé pour les autres chapitres */
const folds = () => [...$('chap').querySelectorAll('.g')].filter(g => g.querySelector('[data-fold]'));
function foldLabel() { const b = $('foldall'); if (b) b.textContent = folds().some(g => !g.classList.contains('shut')) ? 'Tout réduire' : 'Tout déplier'; }
function setShut(g, shut) { g.classList.toggle('shut', shut); g.querySelector('.gh [data-fold]').setAttribute('aria-expanded', !shut); }
function foldAll() { const shut = folds().some(g => !g.classList.contains('shut')); folds().forEach(g => setShut(g, shut)); lsSet('fold', shut); foldLabel(); }
function showCur() {
  const c = $('sl').querySelector('.cur'); if (!c) return;
  const r = c.getBoundingClientRect(), t = $('sl').getBoundingClientRect(); if (r.top < t.top || r.bottom > t.bottom) $('sl').scrollTop += r.top - t.top - t.height / 3;
}

/* ---------- limites d'une section ----------
   Un signet ne donne que la page. On retrouve son titre dans le texte pour savoir à quelle hauteur il commence.
   Si la section suivante débute en milieu de page, cette page contient aussi la fin de la section lue : on la garde.
   Dans le doute, on la garde aussi. */
const flat = s => norm(s).replace(/\+/g, 'plus').replace(/[^a-z0-9]/g, '');
const lineCache = new WeakMap();
async function pageLines(pdf, p) {
  let m = lineCache.get(pdf); if (!m) lineCache.set(pdf, m = new Map());
  if (m.has(p)) return m.get(p);
  const page = await pdf.getPage(p), vp = page.getViewport({ scale: 1 }), rows = new Map();
  for (const it of (await page.getTextContent()).items) {
    if (!it.str.trim()) continue;
    const [x, y] = vp.convertToViewportPoint(it.transform[4], it.transform[5]), k = Math.round(y);
    (rows.get(k) || rows.set(k, []).get(k)).push([x, it.str, Math.hypot(it.transform[2], it.transform[3])]);
  }
  const out = { ratio: vp.height / vp.width, rows: [...rows].map(([y, r]) => ({ y: (y - Math.max(...r.map(x => x[2]))) / vp.height, r: r.sort((a, b) => a[0] - b[0]).map(x => x[1]) })).sort((a, b) => a.y - b.y) };
  m.set(p, out); return out;
}
async function headingY(d, pdf, i) {
  const t = d.nodes[i][1], want = new Set([flat(t), flat(t.replace(/^\[[^\]]*\]\s*/, '')), flat(t.replace(/\((if installed)\)/i, '')), 'ecamalert' + flat(t)].filter(x => x.length > 1));
  const { rows } = await pageLines(pdf, d.nodes[i][2]);
  let y = null; for (const l of rows) if (want.has(flat(l.r.join(''))) || l.r.some(s => want.has(flat(s)))) y = l.y;
  // titre sur plusieurs lignes (MEL) : on se repère à son numéro
  const c = splitCode(t)[0]; if (y === null && /^\d\d(-\w+){2}/.test(c)) for (const l of rows) { const f = flat(l.r[0]); if (l.y > .1 && f.length >= Math.min(7, flat(c).length) && flat(c).startsWith(f)) { y = l.y; break; } }
  return y;
}
async function bounds(d, pdf, i) {
  if (d.tpl) { const p = d.nodes[i][2]; return isDir(d, i) ? { a: 1, b: d.pages, y0: null, y1: null, clip: null } : { a: p, b: p, y0: null, y1: null, clip: d.nodes[i][3], rows: d.nodes[i][4] }; }
  const a = d.nodes[i][2] || 1, N = d.nodes, r = { a, b: d.pages, y0: isDir(d, i) ? null : await headingY(d, pdf, i).catch(() => null), y1: null };
  let j = isDir(d, i) ? d.end[i] : i + 1; while (j < N.length && !(N[j][2] >= a)) j++;
  if (j >= N.length) return r;
  const p = N[j][2]; r.b = p;
  try { for (let k = j; k < N.length && N[k][2] === p && r.y1 === null; k++) if (!isDir(d, k)) r.y1 = await headingY(d, pdf, k); } catch {}
  if (p > a && r.y1 !== null && KNOWN[d.short]) {
    const { ratio } = await pageLines(pdf, p);
    if (r.y1 < (ratio > 1.7 ? .1 : .15)) { r.b = p - 1; r.y1 = null; }
  }
  if (p === a && r.y1 !== null && r.y0 !== null && r.y1 <= r.y0) r.y1 = null;
  return r;
}

/* ---------- lecture ---------- */
async function openSection(id, i, page, opts = {}) {
  const d = byId(id); if (!d) return;
  if (!opts.noHist) pushHist();
  if (i >= 0) remember(d, i);
  stopRender(); V.whole = !!opts.whole || i < 0; enter(d, i, 'read');
  const tok = V.token, box = $('pages');
  if (!V.pdf) {
    box.innerHTML = '<div class="empty" style="text-align:center;padding:60px">Ouverture…</div>';
    let pdf; try { pdf = await getPdf(d); } catch (e) { console.error(e); if (tok === V.token) box.innerHTML = '<div class="empty" style="text-align:center;padding:60px">Ce PDF n\'est pas disponible sur cet appareil. Ajoutez-le depuis l\'accueil.</div>'; return; }
    const vp = (await pdf.getPage(1)).getViewport({ scale: 1 });
    if (tok !== V.token) return;
    V.base = { w: vp.width, h: vp.height }; V.pdf = pdf;
  }
  V.clip = V.rows = null;
  const r = V.whole ? { a: 1, b: V.pdf.numPages, y0: null, y1: null } : await bounds(d, V.pdf, i);
  if (tok !== V.token) return;
  Object.assign(V, r); V.b = Math.min(V.b, V.pdf.numPages);
  if (page > V.b) V.b = page;
  build();
  if (page && page !== V.a) scrollToPage(page); else scrollToPage(V.a, V.y0);
}
const CROP = .9;
// pages blanches : le PDF tel quel. Le recadrage ne sert qu'aux pages sombres
const cropped = () => !V.orig && $('pages').classList.contains('inv');
function computeScale() {
  const box = $('pages'), W = box.clientWidth - 24, cols = V.dual ? 2 : 1;
  if (V.clip) return Math.max(.2, Math.min(W, V.d.fit) / ((V.clip[2] - V.clip[0]) * V.base.w) * V.zoom);
  const pw = V.base.w * (cropped() ? CROP : 1), max = V.dual ? 760 : cropped() ? 900 : 1000;
  return Math.max(.2, Math.min((W - (cols - 1) * 20) / cols, max) / pw * V.zoom);
}
let io;
function stopRender() { io?.disconnect(); V.live.forEach(x => x.task?.cancel()); V.live.clear(); }
function build() {
  stopRender();
  if (V.rows) return buildCheck();
  const box = $('pages'), d = V.d; V.scale = computeScale();
  const c = V.clip, w = Math.round(V.base.w * (c ? c[2] - c[0] : cropped() ? CROP : 1) * V.scale), h = Math.round(V.base.h * (c ? c[3] - c[1] : 1) * V.scale);
  let html = ''; for (let p = V.a; p <= V.b; p++) html += `<div class="pg" data-p="${p}" style="width:${w}px;height:${h}px"></div>`;
  if (!V.whole) {
    const n = neighbor(1), v = neighbor(-1);
    html += `<div class="nexts">${v >= 0 ? `<button data-nav="-1"><small>Précédente</small>${esc(d.nodes[v][1])}</button>` : ''}${n >= 0 ? `<button class="r" data-nav="1"><small>Suivante</small>${esc(d.nodes[n][1])}</button>` : ''}</div>`;
  }
  box.classList.toggle('dual', V.dual && !c); box.innerHTML = html;
  V.els = [...box.querySelectorAll('.pg')];
  io = new IntersectionObserver(es => { for (const e of es) { const p = +e.target.dataset.p; if (e.isIntersecting) renderPage(p, e.target); else unrender(p); } }, { root: box, rootMargin: '100% 0px' });
  V.els.forEach(el => io.observe(el));
  $('whole').setAttribute('aria-pressed', V.whole); $('f2').setAttribute('aria-pressed', V.dual); $('orig').setAttribute('aria-pressed', V.orig);
}
/* repère les marges blanches et la plus grande bande entièrement blanche de la page (aucun pixel d'encre n'est retiré) */
function inkBox(cv) {
  const { width: W, height: H } = cv, px = new Uint32Array(cv.getContext('2d').getImageData(0, 0, W, H).data.buffer);
  let l = W, r = 0, run = 0, g0 = 0, g1 = 0;
  for (let y = 0, o = 0; y < H; y++, o += W) {
    let x = 0; while (x < W && px[o + x] === 0xffffffff) x++;
    if (x === W) { run++; if (run > g1 - g0) { g0 = y - run + 1; g1 = y + 1; } continue; }
    run = 0; if (x < l) l = x;
    let z = W - 1; while (px[o + z] === 0xffffffff) z--; if (z > r) r = z;
  }
  return { l, r: r + 1, g0, g1 };
}
/* thème sombre : on inverse la clarté mais pas la teinte, pour que l'ambre reste ambre et le rouge rouge */
function darken(cv) {
  const c = cv.getContext('2d'), im = c.getImageData(0, 0, cv.width, cv.height), a = im.data;
  for (let i = 0; i < a.length; i += 4) {
    const x = a[i], y = a[i + 1], z = a[i + 2], k = 255 - Math.max(x, y, z) - Math.min(x, y, z);
    a[i] = 20 + (x + k) * .92; a[i + 1] = 20 + (y + k) * .92; a[i + 2] = 20 + (z + k) * .92;
  }
  c.putImageData(im, 0, 0);
}
/* netteté : sur un écran peu dense, on dessine à deux fois la taille puis le navigateur réduit, le texte est plus fin et régulier */
function density(vp) {
  const r = window.devicePixelRatio || 1, want = r < 2 ? r * 2 : Math.min(r, 3);
  return Math.min(want, Math.sqrt(24e6 / (vp.width * vp.height))); // plafond mémoire par page
}
async function renderPage(p, el) {
  if (V.live.has(p)) return;
  const rec = { task: null }; V.live.set(p, rec);
  const pdf = V.pdf, scale = V.scale, ok = () => V.live.get(p) === rec && V.pdf === pdf;
  try {
    const page = await pdf.getPage(p); if (!ok()) return;
    const vp = page.getViewport({ scale }), dpr = density(vp), src = document.createElement('canvas');
    src.width = Math.floor(vp.width * dpr); src.height = Math.floor(vp.height * dpr);
    rec.task = page.render({ canvasContext: src.getContext('2d', { alpha: false, willReadFrequently: true }), viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null });
    await rec.task.promise; if (!ok()) return;
    if (V.clip) { // une seule section de la page, agrandie
      const [x0, y0, x1, y1] = V.clip, W = src.width, H = src.height, cv = document.createElement('canvas');
      cv.width = Math.round((x1 - x0) * W); cv.height = Math.round((y1 - y0) * H);
      cv.getContext('2d', { alpha: false }).drawImage(src, -Math.round(x0 * W), -Math.round(y0 * H));
      if ($('pages').classList.contains('inv')) darken(cv);
      el.textContent = ''; el.appendChild(cv); return;
    }
    let cv = src, left = 0, k = 1, g0 = src.height, cut = 0;
    if (cropped()) {
      const b = inkBox(src), W = Math.round(V.base.w * CROP * scale * dpr), ink = b.r - b.l;
      let cw = W;
      if (ink > 0 && ink <= W) left = Math.max(0, Math.min(src.width - W, Math.round(b.l - (W - ink) / 2)));
      else if (ink > 0) { cw = src.width; k = W / cw; }
      const gap = b.g1 - b.g0, keep = Math.round(src.height * .035);
      if (!V.whole && !V.dual && gap > src.height * .12) { cut = gap - keep; g0 = b.g0 + Math.round(keep / 2); }
      cv = document.createElement('canvas'); cv.width = Math.min(cw, src.width); cv.height = src.height - cut;
      const c = cv.getContext('2d', { alpha: false }); c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height);
      c.drawImage(src, 0, 0, src.width, g0, -left, 0, src.width, g0);
      const rest = src.height - g0 - cut; if (rest > 0) c.drawImage(src, 0, g0 + cut, src.width, rest, -left, g0, src.width, rest);
    }
    if ($('pages').classList.contains('inv')) darken(cv);
    const mx = x => (x - left / dpr) * k, my = y => (y * dpr <= g0 ? y : Math.max(g0 / dpr, y - cut / dpr)) * k;
    el._y = my; // pour viser un titre après recadrage
    const oldH = el.offsetHeight, above = el.offsetTop + oldH <= $('pages').scrollTop + 1;
    el.style.width = cv.width / dpr * k + 'px'; el.style.height = cv.height / dpr * k + 'px';
    if (above && !V.dual) $('pages').scrollTop += el.offsetHeight - oldH;
    el.textContent = ''; el.appendChild(cv);
    if (!V.whole && p === V.a && V.y0 !== null && V.sec >= 0) {
      const m = document.createElement('i'); m.className = 'mk'; const t = my(V.y0 * vp.height);
      const e = V.a === V.b && V.y1 !== null ? my(V.y1 * vp.height) - 8 : t + 26 * scale; m.style.cssText = `top:${t}px;height:${Math.max(12, e - t)}px`; el.appendChild(m);
    }
    await textLayer(page, vp, el, { left: left / dpr, g0: g0 / dpr, cut: cut / dpr, k }, ok); if (!ok()) return;
    if (V.d.short === 'MEL') melLinks(V.d, await page.getTextContent(), vp, el, mx, my); if (!ok()) return;
    for (const an of await page.getAnnotations({ intent: 'display' })) {
      if (an.subtype !== 'Link' || (!an.dest && !an.url)) continue;
      const [x1, y1, x2, y2] = vp.convertToViewportRectangle(an.rect), a = document.createElement('a'), t = my(Math.min(y1, y2));
      a.style.cssText = `left:${mx(Math.min(x1, x2))}px;top:${t}px;width:${Math.abs(x2 - x1) * k}px;height:${my(Math.max(y1, y2)) - t}px`;
      if (an.url) { a.href = an.url; a.target = '_blank'; a.rel = 'noopener'; } else { a.href = '#'; a.onclick = ev => { ev.preventDefault(); followDest(an.dest); }; }
      if (ok()) el.appendChild(a);
    }
  } catch (e) { if (e?.name !== 'RenderingCancelledException') console.warn(e); }
}
/* MEL : les renvois « Refer to Item 21-28-03 » et « Refer to OpsProc 21-26-01A » ne sont pas des liens dans le PDF, on les rend cliquables */
const MEAS = document.createElement('canvas').getContext('2d'); MEAS.font = 'italic 20px Arial, Helvetica, sans-serif';
const melCode = c => c.replace(/–/g, '-');
function melRef(d, kind, code) {
  if (!d.refs) {
    d.refs = { item: new Map(), ops: new Map() }; let m = null;
    d.nodes.forEach(([, t, p], i) => {
      if (/^MEL Items$/i.test(t)) m = d.refs.item; else if (/^MEL Operational Procedures$/i.test(t)) m = d.refs.ops; else if (/^MEL Entries$/i.test(t)) m = null;
      const c = m && p && /^(\d\d(?:-\d\d){2,3})([A-Z]?)((?:\([A-Z]\))*) /.exec(t); if (!c) return;
      for (const x of c[2] ? (c[2] + c[3]).match(/[A-Z]/g) : ['']) if (!m.has(c[1] + x)) m.set(c[1] + x, i);
    });
  }
  const m = kind === 'Item' ? d.refs.item : d.refs.ops, c = melCode(code);
  return m.get(c) ?? (kind === 'Item' ? m.get(c.replace(/[A-Z]$/, '')) : undefined);
}
function melLinks(d, content, vp, el, mx, my) {
  let text = ''; const at = [];
  for (const it of content.items) { if (it.str) { at.push([text.length, it]); text += it.str; } if (it.hasEOL || it.str) text += ' '; }
  for (const m of text.matchAll(/(?:Refer to\s+)?\b(Item|OpsProc)\s+(\d\d(?:[-–]\d\d){2,3}[A-Z]?)/g)) {
    const i = melRef(d, m[1], m[2]); if (i === undefined) continue;
    const s = m.index, e = s + m[0].length;
    for (const [o, it] of at) {
      const n = it.str.length, a = Math.max(s, o), b = Math.min(e, o + n); if (a >= b || !it.str.slice(a - o, b - o).trim()) continue;
      const h = Math.hypot(it.transform[2], it.transform[3]), [x, y] = vp.convertToViewportPoint(it.transform[4], it.transform[5]), w = it.width * vp.scale, l = document.createElement('a');
      const m2 = MEAS.measureText(it.str).width || 1, at2 = q => x + w * MEAS.measureText(it.str.slice(0, q - o)).width / m2, x0 = mx(at2(a)), y0 = my(y - h * vp.scale) - 4, y1 = my(y) + 5;
      l.className = 'ref'; l.href = '#'; l.title = d.nodes[i][1]; l.style.cssText = `left:${x0}px;top:${y0}px;width:${mx(at2(b)) - x0}px;height:${y1 - y0}px`;
      l.onclick = ev => { ev.preventDefault(); openNode(d, i); }; el.appendChild(l);
    }
  }
}
/* texte invisible posé sur la page, pour sélectionner et copier. Il suit le recadrage : décalage à gauche et bande blanche retirée */
async function textLayer(page, vp, el, c, ok) {
  const box = document.createElement('div'), divs = []; box.className = 'txt';
  box.style.cssText = `--scale-factor:${vp.scale};left:${-c.left * c.k}px;transform:scale(${c.k})`;
  const content = await page.getTextContent(); if (!ok()) return;
  await pdfjs.renderTextLayer({ textContentSource: content, container: box, viewport: vp, textDivs: divs }).promise; if (!ok()) return;
  el.appendChild(box);
  if (c.cut) { const move = divs.filter(x => x.offsetTop > c.g0); move.forEach(x => { x.style.marginTop = -c.cut + 'px'; }); }
}
function unrender(p) { const r = V.live.get(p); if (!r) return; r.task?.cancel(); V.live.delete(p); const el = V.els[p - V.a]; if (el) el.textContent = ''; }
async function followDest(dest) {
  try {
    if (typeof dest === 'string') dest = await V.pdf.getDestination(dest);
    gotoPage(typeof dest[0] === 'number' ? dest[0] + 1 : (await V.pdf.getPageIndex(dest[0])) + 1);
  } catch { toast('Renvoi introuvable'); }
}
function firstAt(d, page) { // premier signet qui commence sur cette page, sinon la section qui la contient
  const s = d.secs.find(([p, i]) => p === page && !isDir(d, i)); return s ? s[1] : sectionAt(d, page);
}
function gotoPage(p) {
  const d = V.d; if (!d) return;
  p = Math.max(1, Math.min(d.pages, p | 0));
  if (V.mode === 'read' && V.whole) { pushHist(); return scrollToPage(p); }
  openSection(d.id, firstAt(d, p), p);
}
function scrollToPage(p, y) {
  if (!V.els.length) return;
  p = Math.max(V.a, Math.min(V.b, p | 0));
  const el = V.els[p - V.a], h = V.base.h * V.scale;
  // on ne saute l'en-tête de page que si le titre est plus bas que le haut de page
  $('pages').scrollTop = el.offsetTop - 12 + (y > .2 ? (el._y ? el._y(y * h) : y * h) - 16 : 0);
  V.page = p; onPage();
}
function currentPage() {
  const y = $('pages').scrollTop + $('pages').clientHeight * .3, L = V.els;
  let lo = 0, hi = L.length - 1, r = 0;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (L[m].offsetTop <= y) { r = m; lo = m + 1; } else hi = m - 1; }
  return V.a + (V.dual ? r - r % 2 : r);
}
function onPage() {
  if (document.activeElement !== $('pn')) $('pn').value = V.page;
  if (V.whole && !(V.d.tpl && V.d.nodes[V.sec]?.[2] === V.page)) { const s = sectionAt(V.d, V.page); if (s !== V.sec && s >= 0) { V.sec = s; renderSide(); head(); } }
}
let raf = 0;
$('pages').addEventListener('scroll', () => {
  if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (V.mode !== 'read' || !V.els.length) return; const p = currentPage(); if (p !== V.page) { V.page = p; onPage(); } });
}, { passive: true });
function relayout() {
  if (V.mode === 'read' && V.rows) return $('pages').firstElementChild?.style.setProperty('--z', V.zoom);
  if (V.mode !== 'read' || !V.pdf || !V.els.length) return;
  const p = V.page, box = $('pages'), el = V.els[p - V.a], off = (box.scrollTop - el.offsetTop) / (el.offsetHeight || 1);
  build(); const ne = V.els[p - V.a]; box.scrollTop = ne.offsetTop + off * ne.offsetHeight;
}
let lastW = 0;
new ResizeObserver(() => { const w = $('pages').clientWidth; if (w > 0 && Math.abs(w - lastW) > 2) { lastW = w; relayout(); } }).observe($('pages'));

function neighbor(k) {
  const L = V.d.leaves, i = V.sec; if (!L.length || i < 0) return -1;
  if (k > 0) return L.find(x => x >= (isDir(V.d, i) ? V.d.end[i] : i + 1)) ?? -1;
  let r = -1; for (const x of L) { if (x >= i) break; r = x; } return r;
}
function navSection(k) { if (V.mode !== 'read' || V.whole) return; const j = neighbor(k); if (j >= 0) openSection(V.d.id, j); }

function head() {
  const d = V.d, i = V.sec, top = i < 0 || i === d.top, read = V.mode === 'read';
  $('crumb').innerHTML = [d.top, ...(top ? [] : trail(d, i))].map(a => `<button data-node="${a}">${esc(a === d.top ? d.short : d.nodes[a][1])}</button>`).join('<span>/</span>');
  $('crumb').classList.toggle('hide', top || !read);
  $('mname').textContent = read ? '' : `${nameOf(d)}${revOf(d) ? ', révision du ' + revOf(d) : ''}`; $('mname').classList.toggle('hide', read);
  $('stitle').innerHTML = top ? '' : titleHTML(d.nodes[i][1]);
  $('stitle').classList.toggle('hide', !read);
  ['nt', 'star', 'prev', 'next', 'more', 'tog'].forEach(k => $(k).classList.toggle('hide', !read || (k === 'tog' && !!d.cl) || (k === 'nt' && (!!d.photo || (!V.whole && !!d.nodes[i]?.[4])))));
  $('prev').disabled = !read || V.whole || neighbor(-1) < 0; $('next').disabled = !read || V.whole || neighbor(1) < 0;
  $('star').setAttribute('aria-pressed', ls('favs', []).some(f => f.doc === d.id && f.i === i));
}

/* ---------- checklist interactive ----------
   Les lignes sont découpées dans le PDF de l'utilisateur, rien n'est recopié : le texte est exactement celui du document.
   Bleu : à faire, cadre : ligne en cours, vert : faite. « C/L COMPLETE » ramène au menu, qui met en avant la suivante. */
const CLMAX = 10 * 3600e3;
function clAll() { const c = ls('cl', {}); return c.t && Date.now() - c.t < CLMAX ? c : {}; } // coches d'un vol précédent : oubliées après 10 h
const clOf = (d, i) => clAll()[d.id + ':' + i] || { a: [] }; // a : lignes cochées, c : terminée, g : centrage
function clSet(d, i, v) { const c = clAll(), k = d.id + ':' + i; if (v && (v.a.length || v.c || v.g)) c[k] = v; else delete c[k]; c.t = Date.now(); lsSet('cl', c); }
const clList = d => d.nodes.map((n, i) => i).filter(i => d.nodes[i][4]?.length);
const isOpt = (d, i) => d.nodes[i][5] === 'opt', clTitle = (d, i) => isOpt(d, i) ? `&lt;&lt; ${esc(d.nodes[i][1])} &gt;&gt;` : esc(d.nodes[i][1]);
function clNext(d) { // la suivante : après la dernière terminée, sans « departure change » qui ne sert qu'au besoin
  const L = clList(d).filter(i => !isOpt(d, i)); let k = -1; L.forEach((i, n) => { if (clOf(d, i).c) k = n; });
  return L[k + 1] ?? -1;
}
function clMenu(d) {
  const nx = clNext(d);
  $('chap').innerHTML = `<div class="clm"><h1>${esc(d.name)}</h1><div class="cml">${clList(d).map(i => {
    const { a, c } = clOf(d, i), n = d.nodes[i][4].length, on = a.length || c;
    return `<div class="cmr${i === nx ? ' nx' : ''}">${on ? `<button class="crs" data-clreset="${i}">Reset</button>` : ''}<button class="cm${c ? ' done' : ''}${isOpt(d, i) ? ' opt' : ''}" data-node="${i}">${clTitle(d, i)}${on && a.length < n ? `<i class="pie" style="--p:${a.length / n * 100}%" aria-label="${a.length} sur ${n}"></i>` : ''}</button></div>`;
  }).join('')}</div><div class="cmf"><button data-node="${d.nodes.findIndex((n, i) => i && !n[3])}">Page PDF</button>${Object.keys(clAll()).some(k => k.startsWith(d.id + ':')) ? '<button data-clreset="all">Reset all</button>' : ''}<button class="tr" data-node="${d.nodes.findIndex(n => n[5] === 'trim')}">Takeoff CG / Trim pos</button></div></div>`;
  $('chap').scrollTop = 0;
}
/* coupe une ligne en deux autour des pointillés : l'item à gauche, la réponse à droite */
function splitLine(im) {
  const { width: W, height: H, data: a } = im, runs = []; let u = null;
  for (let x = 0; x <= W; x++) {
    let t = H, b = -1; if (x < W) for (let y = 0; y < H; y++) if (a[(y * W + x) * 4 + 3] > 90) { if (y < t) t = y; b = y; }
    if (b >= 0) { if (!u) runs.push(u = { x0: x, t, b }); u.x1 = x + 1; u.t = Math.min(u.t, t); u.b = Math.max(u.b, b); } else u = null;
  }
  let best = [0, 0], s = 0; const dot = q => q.x1 - q.x0 <= 9 && q.b - q.t <= 9 && q.t > H * .45;
  runs.forEach((q, k) => { if (!dot(q)) s = k + 1; else if (k + 1 - s > best[1] - best[0]) best = [s, k + 1]; });
  if (best[1] - best[0] < 5) return [[0, W]];
  return [[runs[0].x0, runs[best[0] - 1].x1], [runs[best[1]].x0, runs.at(-1).x1]].map(([x, y]) => [Math.max(0, x - 1), Math.min(W, y + 1)]);
}
async function strips(d, pdf) {
  if (d.strips) return d.strips;
  const Z = 5, page = await pdf.getPage(1), vp = page.getViewport({ scale: Z }), cv = document.createElement('canvas'), out = new Map();
  cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
  const c = cv.getContext('2d', { alpha: false, willReadFrequently: true }); await page.render({ canvasContext: c, viewport: vp }).promise;
  const cut = (x0, y0, x1, y1) => { // l'encre devient un masque : la couleur suit l'état de la ligne
    const im = c.getImageData(x0, y0, x1 - x0, y1 - y0), a = im.data;
    for (let k = 0; k < a.length; k += 4) { const v = 255 - (a[k] + a[k + 1] + a[k + 2]) / 3; a[k] = a[k + 1] = a[k + 2] = 0; a[k + 3] = v < 28 ? 0 : v; }
    return im;
  };
  const img = (im, x0, x1) => { const o = document.createElement('canvas'); o.width = x1 - x0; o.height = im.height; o.getContext('2d').putImageData(im, -x0, 0); return { url: o.toDataURL(), w: (x1 - x0) / Z, h: im.height / Z }; };
  d.nodes.forEach((n, i) => n[4]?.length && out.set(i, n[4].map(([x0, y0, x1, y1]) => {
    const X0 = Math.round(x0 * cv.width), X1 = Math.round(x1 * cv.width), Y0 = Math.round(y0 * cv.height), Y1 = Math.round(Math.min(y1, y0 + .0183) * cv.height), Y2 = Math.round(y1 * cv.height);
    const im = cut(X0, Y0, X1, Y1), sub = Y2 > Y1 + 9 ? cut(X0, Y1, X0 + Math.round((X1 - X0) * .6), Y2) : null;
    return { p: splitLine(im).map(([a, b]) => img(im, a, b)), sub: sub && img(sub, 0, sub.width) };
  })));
  cv.width = cv.height = 0; return d.strips = out;
}
async function buildCheck() {
  const box = $('pages'), d = V.d, i = V.sec, tok = V.token; box.classList.remove('dual'); V.els = [];
  if (d.nodes[i][5] === 'trim') return buildTrim();
  let S; try { S = (await strips(d, V.pdf)).get(i); } catch (e) { console.error(e); if (tok === V.token) { V.rows = null; build(); } return; }
  if (tok !== V.token) return;
  const im = x => `<i class="im" style="--w:${x.w};--h:${x.h};-webkit-mask-image:url(${x.url});mask-image:url(${x.url})"></i>`;
  box.innerHTML = `<div class="clq" style="--z:${V.zoom}"><div class="cl"><div class="clh"><h2>${clTitle(d, i)}</h2><button data-clreset="${i}" id="clr">Reset</button></div>
    <div class="ckb">${S.map((x, k) => `<button class="ck" data-ck="${k}" aria-label="Ligne ${k + 1}"><span class="ln">${im(x.p[0])}<i class="dt"></i>${x.p[1] ? im(x.p[1]) : ''}</span>${x.sub ? `<span class="sub">${im(x.sub)}</span>` : ''}</button>`).join('')}</div>
    <p class="end">// END</p><button class="cle" id="cle" data-cldone>C/L complete${isOpt(d, i) ? ' &amp; reset' : ''}</button></div></div>`;
  box.scrollTop = 0; paintCheck();
}
function paintCheck() {
  const { a } = clOf(V.d, V.sec), cur = V.rows.findIndex((_, k) => !a.includes(k));
  $('pages').querySelectorAll('.ck').forEach((b, k) => { b.setAttribute('aria-pressed', a.includes(k)); b.classList.toggle('now', k === cur); });
  $('clr').classList.toggle('off', !a.length); $('cle').classList.toggle('now', cur < 0);
}
function tick(k) {
  const v = clOf(V.d, V.sec), on = !v.a.includes(k); clSet(V.d, V.sec, on ? { ...v, a: [...v.a, k] } : { a: v.a.filter(x => x !== k) }); paintCheck();
  if (on) ($('pages').querySelector('.ck.now') || $('cle')).scrollIntoView({ block: 'nearest' });
}
function clDone() { const d = V.d, i = V.sec; clSet(d, i, isOpt(d, i) ? null : { ...clOf(d, i), c: 1 }); openFolder(d.id, d.top); }
function clResetBtn(k) {
  const d = V.d; if (k === 'all') { const c = clAll(); for (const x in c) if (x.startsWith(d.id + ':')) delete c[x]; lsSet('cl', c); } else clSet(d, +k, null);
  V.mode === 'read' ? paintCheck() : clMenu(d);
}
/* centrage décollage et position du trim : échelle de la checklist A320, linéaire de 17 % (2.5 UP) à 40 % (2.5 DN), 0 à 28.5 %.
   De 10.5 à 17 % et de 40 à 43 %, le trim reste sur 2.5. */
const trimOf = g => { const t = Math.round(Math.max(-2.5, Math.min(2.5, (28.5 - g) / 4.6)) * 10) / 10; return t ? Math.abs(t).toFixed(1) + (t > 0 ? ' UP' : ' DN') : '0'; };
function buildTrim() {
  const x = g => 130 + (Math.max(17, Math.min(40, g)) - 17) * 740 / 23, d = V.d, i = V.sec, line = (a, y0, y1) => `<path d="M${a} ${y0}V${y1}"/>`, tx = (a, y, t, c = '') => `<text x="${a}" y="${y}" ${c}>${t}</text>`;
  const cg = [18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38], tr = [2.5, 2, 1, 0, -1, -2, -2.5];
  $('pages').innerHTML = `<div class="clq" style="--z:${V.zoom}"><div class="cl"><div class="clh"><h2>${esc(d.nodes[i][1])}</h2><button id="clr" class="off">Reset</button></div>
    <svg id="tsc" viewBox="0 0 1000 250" role="img" aria-label="Échelle centrage et trim"><defs><pattern id="hat" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0V9" stroke="#e5392f" stroke-width="7"/></pattern></defs>
      <rect x="8" y="118" width="122" height="9" fill="url(#hat)"/><rect x="870" y="118" width="122" height="9" fill="url(#hat)"/><path d="M8 117H130M870 117H992"/><path d="M130 117H870" stroke="#5fce3e"/>
      ${line(130, 90, 117)}${line(870, 90, 117)}${cg.map(g => line(x(g), 90, 117)).join('')}${tr.map(t => line(x(28.5 - t * 4.6), 119, 142)).join('')}
      ${tx(133, 80, '10.5 / 17', 'text-anchor="end"')}${tx(867, 80, '40 / 43', 'text-anchor="start"')}${cg.map(g => tx(x(g), 80, g, (g - 18) % 4 ? (g > 22 && g < 36 || g === 22 ? '' : 'class="o"') : 'class="o"')).join('')}${tr.map(t => tx(x(28.5 - t * 4.6), 164, Math.abs(t))).join('')}
      ${tx(8, 106, 'T.O. CG', 'class="l"')}${tx(8, 150, 'TRIM POS', 'class="l"')}${tx(8, 192, 'NOSE UP', 'class="l k"')}${tx(992, 192, 'NOSE DOWN', 'class="r"')}
      <g id="tmk"><path class="v" d="M0 50V186"/><path class="a" d="M-15 32H15L0 50Z"/><path class="b" d="M-15 200H15L0 182Z"/><text class="a" y="24"></text><text class="b" y="226"></text></g></svg>
    <label class="tin"><span>T.O. CG</span><input id="tcg" inputmode="decimal" autocomplete="off" maxlength="4" placeholder="10.5 à 43" aria-label="Centrage décollage en %"><span>%</span><b id="tout"></b></label><p class="end">A320</p></div></div>`;
  const inp = $('tcg'), svg = $('tsc');
  const paint = g => {
    const ok = g >= 10.5 && g <= 43, m = $('tmk'); m.style.display = ok ? '' : 'none'; $('clr').classList.toggle('off', !inp.value);
    $('tout').textContent = ok ? `THS ${trimOf(g)}` : inp.value ? 'Hors limites' : ''; $('tout').classList.toggle('ko', !ok);
    if (ok) { m.setAttribute('transform', `translate(${x(g)} 0)`); m.querySelector('text.a').textContent = g.toFixed(1) + '%'; m.querySelector('text.b').textContent = trimOf(g); }
    clSet(d, i, ok ? { a: [], g } : null);
  };
  const g0 = clOf(d, i).g; if (g0) inp.value = g0.toFixed(1); paint(g0 ?? NaN);
  inp.oninput = () => paint(/^\d+([.,]\d?)?$/.test(inp.value.trim()) ? parseFloat(inp.value.replace(',', '.')) : NaN);
  inp.onkeydown = e => { if (e.key === 'Enter') inp.blur(); };
  $('clr').onclick = () => { inp.value = ''; paint(NaN); };
  // on peut aussi glisser le repère sur l'échelle, de 17 à 40 %
  const drag = e => { const r = svg.getBoundingClientRect(), g = Math.round((17 + ((e.clientX - r.left) / r.width * 1000 - 130) * 23 / 740) * 10) / 10; inp.value = Math.max(17, Math.min(40, g)).toFixed(1); paint(+inp.value); };
  svg.onpointerdown = e => { svg.setPointerCapture(e.pointerId); drag(e); svg.onpointermove = drag; }; svg.onpointerup = svg.onpointercancel = () => { svg.onpointermove = null; };
}

/* ---------- sommaire ---------- */
/* en lecture, seulement les sections voisines */
function renderSide() {
  const d = V.d, i = V.sec; if (!d || V.mode !== 'read') return;
  const f = i < 0 ? d.top : isDir(d, i) ? i : upOf(d, i), favs = favSet(d);
  $('sup').dataset.node = f; $('sup').innerHTML = `${BACK}<span>${esc(f === d.top || f < 0 ? d.short : d.nodes[f][1])}</span>`;
  $('sl').innerHTML = kids(d, f).filter(k => !SKIP.test(d.nodes[k][1]) || k === i).map(k => `<button class="ent${k === i || (i > k && i < d.end[k]) ? ' cur' : ''}" data-node="${k}">${titleHTML(d.nodes[k][1])}${favs.has(target1(d, k)) ? FAVM : ''}${isDir(d, k) && !single(d, k) ? GO : ''}</button>`).join('');
  $('sl').dataset.of = ''; showCur();
}
function toggleFav() {
  const d = V.d, i = V.sec; if (!d || i < 0 || V.mode !== 'read') return;
  setFav(d, i); head(); const y = $('sl').scrollTop; renderSide(); $('sl').scrollTop = y;
}

/* ---------- écrans ---------- */
const narrow = matchMedia('(max-width:900px)');
function showLib() { $('view').classList.add('hide'); $('lib').classList.remove('hide'); renderLib(); renderTabs(); applyUpdate(); }
function toggleSide() {
  if (narrow.matches) $('view').classList.toggle('drawer');
  else lsSet('closed', $('view').classList.toggle('closed'));
}
let tt;
function toast(t) { const e = $('toast'); e.textContent = t; e.classList.remove('hide'); clearTimeout(tt); tt = setTimeout(() => e.classList.add('hide'), 2600); }
function ask(text, ok) {
  $('dlgt').textContent = text; $('dlg').classList.remove('hide'); $('dlgy').focus();
  $('dlgy').onclick = () => { $('dlg').classList.add('hide'); ok(); };
  $('dlgn').onclick = () => $('dlg').classList.add('hide');
}
function zoom(k) { V.zoom = k ? Math.min(4, Math.max(.4, V.zoom * k)) : 1; lsSet('zoom', V.zoom); zoomLabel(); relayout(); }
function zoomLabel() { $('z1').textContent = Math.round(V.zoom * 100) + ' %'; }
zoomLabel();
/* l'app elle-même ne zoome pas : pincement, double appui, Ctrl + molette et Ctrl + / − (qui agissent alors sur le document) */
for (const t of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(t, e => e.preventDefault(), { passive: false });
document.addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
document.addEventListener('wheel', e => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
document.addEventListener('dblclick', e => { if (!e.target.closest('.txt,input')) e.preventDefault(); });
document.addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || !/^[-+=_0]$/.test(e.key)) return;
  e.preventDefault(); if (V.mode === 'read' && !$('view').classList.contains('hide')) e.key === '0' ? zoom() : zoom(/[-_]/.test(e.key) ? 1 / 1.15 : 1.15);
});
const root = document.documentElement, sysDark = matchMedia('(prefers-color-scheme:dark)');
const isDark = () => root.dataset.theme ? root.dataset.theme === 'dark' : sysDark.matches;
let inv = ls('inv', true);
function applyTheme() { barColor(); const on = inv && isDark() && !V.d?.photo, was = $('pages').classList.contains('inv'); $('pages').classList.toggle('inv', on); root.classList.toggle('invon', on || !isDark()); $('orig').classList.toggle('hide', !on); $('nt').setAttribute('aria-pressed', !inv); $('nt').title = inv ? 'Pages blanches (P)' : 'Pages sombres (P)'; $('nt').setAttribute('aria-label', 'Pages blanches'); if (on !== was) relayout(); }
function toggleTheme() { const t = isDark() ? 'light' : 'dark'; root.dataset.theme = t; lsSet('theme', t); applyTheme(); }
function toggleInv() { inv = !inv; lsSet('inv', inv); applyTheme(); }

/* ---------- événements ---------- */
$('home').onclick = showLib;
$('find').onclick = $('find2').onclick = openPal; $('palx').onclick = closePal;
$('theme').onclick = toggleTheme; sysDark.addEventListener('change', applyTheme);
new MutationObserver(applyTheme).observe(root, { attributeFilter: ['data-theme'] });
document.addEventListener('click', e => {
  const t = e.target, g = s => t.closest(s); let m;
  if ((m = g('[data-folder]'))) { const d = byId(m.dataset.folder); closePal(); return openManual(d); }
  if ((m = g('[data-sec]'))) { closePal(); return openNode(byId(m.dataset.sec), +m.dataset.i); }
  if (g('[data-favs]')) return openFavs(V.d.id);
  if ((m = g('[data-star]'))) { const on = setFav(V.d, +m.dataset.star); m.setAttribute('aria-pressed', on); return renderTop(V.d, V.mode === 'favs' ? undefined : place(V.d, V.sec)); }
  if ((m = g('[data-fold]'))) { const x = m.closest('.g'); setShut(x, !x.classList.contains('shut')); return foldLabel(); }
  if ((m = g('[data-ck]'))) return tick(+m.dataset.ck);
  if (g('[data-cldone]')) return clDone();
  if ((m = g('[data-clreset]'))) return clResetBtn(m.dataset.clreset);
  if (g('#foldall')) return foldAll();
  if ((m = g('[data-node]'))) { const i = +m.dataset.node; return i < 0 || i === V.d.top ? openManual(V.d) : openNode(V.d, i); }
  if ((m = g('[data-pick]'))) { const i = +m.dataset.pick; return openNode(V.d, i); }
  if ((m = g('[data-readall]'))) return openSection(V.d.id, m.dataset.readall ? +m.dataset.readall : -1);
  if ((m = g('[data-nav]'))) return navSection(+m.dataset.nav);
  if (t === $('pal')) return closePal();
  if (!g('#menu,#more')) $('menu').classList.add('hide');
  if ($('view').classList.contains('drawer') && !g('#side,#tog')) $('view').classList.remove('drawer');
});
sortable($('mans'), '.man'); sortable($('mt'), 'button');
$('addb').onclick = () => $('file').click();
$('mans').addEventListener('click', e => {
  const t = e.target.closest('[data-del]'); if (!t) return; const d = byId(t.dataset.del);
  ask(`Retirer ${d.short} de cet appareil ?`, async () => { try { await idb.del(d.id); } catch {} if (REMOTE && d.id.startsWith('r-') || ls('rsizes', []).includes(d.size)) lsSet('rskip', [...new Set([...ls('rskip', []), d.size])]); opened.get(d.id)?.destroy(); opened.delete(d.id); docs = docs.filter(x => x !== d); if (V.d === d) { stopRender(); V.d = V.pdf = null; V.mode = ''; } hist = hist.filter(h => h.id !== d.id); hpos = hist.length; showLib(); });
});
$('file').onchange = e => { importFiles([...e.target.files]); e.target.value = ''; };
$('lib').addEventListener('dragover', e => { e.preventDefault(); $('addb').classList.add('drag'); });
$('lib').addEventListener('dragleave', () => $('addb').classList.remove('drag'));
$('lib').addEventListener('drop', e => { e.preventDefault(); $('addb').classList.remove('drag'); importFiles([...e.dataTransfer.files]); });
$('q').addEventListener('input', renderRes);
$('q').addEventListener('keydown', e => {
  if (e.key === 'ArrowDown') { e.preventDefault(); moveSel(1); } else if (e.key === 'ArrowUp') { e.preventDefault(); moveSel(-1); }
  else if (e.key === 'Enter') { e.preventDefault(); pickHit(sel); }
});
$('chips').addEventListener('click', e => { const c = e.target.closest('[data-scope]'); if (c) { scope = c.dataset.scope; renderRes(); $('q').focus(); } });
$('res').addEventListener('click', e => { const h = e.target.closest('[data-hit]'); if (h) pickHit(+h.dataset.hit); });
$('tog').onclick = toggleSide; $('back').onclick = $('back2').onclick = () => hist.length ? histMove(-1) : showLib();
$('prev').onclick = () => navSection(-1); $('next').onclick = () => navSection(1);
$('star').onclick = toggleFav; $('more').onclick = () => $('menu').classList.toggle('hide');
$('zi').onclick = () => zoom(1.15); $('zo').onclick = () => zoom(1 / 1.15); $('z1').onclick = () => zoom();
$('orig').onclick = () => { V.orig = !V.orig; lsSet('orig', V.orig); relayout(); };
$('f2').onclick = () => { V.dual = !V.dual; lsSet('dual2', V.dual); relayout(); };
$('whole').onclick = () => openSection(V.d.id, V.sec, V.page, { whole: !V.whole });
$('nt').onclick = toggleInv;
$('pn').addEventListener('keydown', e => { if (e.key === 'Enter') { const p = parseInt($('pn').value, 10); $('pn').blur(); if (p) gotoPage(p); } });
$('pn').addEventListener('blur', () => { $('pn').value = V.page; });
$('grip').addEventListener('pointerdown', e => {
  const g = e.currentTarget; g.setPointerCapture(e.pointerId); const x0 = $('side').getBoundingClientRect().left;
  const mv = ev => root.style.setProperty('--side', Math.min(600, Math.max(240, ev.clientX - x0)) + 'px');
  const up = () => { g.removeEventListener('pointermove', mv); g.removeEventListener('pointerup', up); lsSet('side', root.style.getPropertyValue('--side')); };
  g.addEventListener('pointermove', mv); g.addEventListener('pointerup', up);
});
document.addEventListener('keydown', e => {
  const typing = /INPUT|TEXTAREA/.test(document.activeElement?.tagName), k = e.key.toLowerCase();
  if ((e.key === '/' && !typing) || (k === 'k' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); return openPal(); }
  if (e.key === 'Escape') { closePal(); ['menu', 'dlg'].forEach(x => $(x).classList.add('hide')); $('view').classList.remove('drawer'); return; }
  if (typing || e.ctrlKey || e.metaKey) return;
  if (e.altKey) { if (e.key === 'ArrowLeft') { e.preventDefault(); histMove(-1); } else if (e.key === 'ArrowRight') { e.preventDefault(); histMove(1); } return; }
  if (k === 'h') return showLib();
  if ($('view').classList.contains('hide')) return;
  if (k === 'b') return V.mode === 'read' && toggleSide();
  // checklist au clavier : Espace ou Entrée coche la ligne en cours, puis valide, puis ouvre la suivante
  if (V.d?.cl && (V.mode === 'folder' || (V.rows?.length && V.mode === 'read')) && (e.key === ' ' || e.key === 'Enter')) {
    e.preventDefault(); if (!e.repeat) $(V.mode === 'read' ? 'pages' : 'chap').querySelector('.ck.now,.cle.now,.nx .cm')?.click(); return;
  }
  if (V.mode !== 'read' || !V.pdf) return;
  const s = V.dual ? 2 : 1;
  if (e.key === ']') navSection(1); else if (e.key === '[') navSection(-1);
  else if (k === 'f') toggleFav(); else if (k === 'n') toggleTheme(); else if (k === 'p' && isDark()) toggleInv();
  else if (e.key === '+' || e.key === '=') zoom(1.15); else if (e.key === '-') zoom(1 / 1.15); else if (e.key === '0') zoom();
  else if (e.key === 'ArrowRight') { e.preventDefault(); V.page + s > V.b && !V.whole ? navSection(1) : scrollToPage(V.page + s); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); V.page - s < V.a && !V.whole ? navSection(-1) : scrollToPage(V.page - s); }
});

/* préférences */
{ const t = ls('theme', null), s = ls('side', null); if (t) root.dataset.theme = t; if (s) root.style.setProperty('--side', s); }
if (ls('closed', false)) $('view').classList.add('closed');
applyTheme();
/* installation : bouton sur PC et Android, consigne sur iPad (Safari n'autorise pas de bouton) */
{
  const alone = matchMedia('(display-mode:standalone)').matches || navigator.standalone, ios = /iPad|iPhone/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  let ask = null;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); ask = e; $('inst').classList.remove('hide'); });
  addEventListener('appinstalled', () => { $('inst').classList.add('hide'); toast('OPSLib est installée'); });
  $('instb').onclick = async () => { if (!ask) return; ask.prompt(); await ask.userChoice; ask = null; $('inst').classList.add('hide'); };
  if (ios && !alone && window.top === window) { $('inst').classList.remove('hide'); $('instb').classList.add('hide'); $('instt').textContent = "Pour installer l'appli : Partager, puis « Sur l'écran d'accueil ». Ouvrez-la ensuite depuis son icône avant d'ajouter vos PDF."; }
}
/* mise à jour automatique : on cherche une nouvelle version à l'ouverture, au retour dans l'appli et toutes les 30 min.
   Elle s'applique tout de suite sur l'accueil ou au lancement, sinon dès qu'on quitte la lecture, et on retrouve sa page. */
let updated = false;
function applyUpdate(force) {
  if (!updated || !$('prog').classList.contains('hide')) return;
  const reading = !$('view').classList.contains('hide');
  if (!force && reading && !document.hidden && performance.now() > 10000) return;
  updated = false;
  try { if (reading && V.d) sessionStorage.setItem('opslib.resume', JSON.stringify(here())); } catch {}
  location.reload();
}
function resume() {
  let h = null; try { h = JSON.parse(sessionStorage.getItem('opslib.resume')); sessionStorage.removeItem('opslib.resume'); } catch {}
  if (!h || !byId(h.id)) return;
  if (h.mode === 'favs') openFavs(h.id, true); else if (h.mode === 'folder') openFolder(h.id, h.i, true); else openSection(h.id, h.i, h.p, { noHist: true, whole: h.whole });
}
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  try {
    const sw = navigator.serviceWorker, had = !!sw.controller; let first = !had;
    sw.addEventListener('controllerchange', () => { if (first) { first = false; return; } updated = true; applyUpdate(); });
    sw.register('sw.js', { updateViaCache: 'none' }).then(reg => {
      let last = Date.now();
      const check = () => { if (Date.now() - last > 60000) { last = Date.now(); reg.update().catch(() => {}); } };
      if (had) reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => { if (document.hidden) applyUpdate(); else check(); });
      addEventListener('online', check); setInterval(check, 30 * 60000);
    }).catch(() => {});
  } catch {}
}
window.balise = { V, docs: () => docs, openSection, openFolder, openFavs, search, bounds, getPdf, headingY, melRef };
loadDocs();
}
