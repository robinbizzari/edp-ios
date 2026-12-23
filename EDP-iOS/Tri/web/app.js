// pas de zoom de la page entière (la visionneuse a son propre zoom)
['gesturestart', 'gesturechange', 'gestureend'].forEach(t => document.addEventListener(t, e => e.preventDefault(), { passive: false }));

(() => {
'use strict';

/* =========================================================
   Utilitaires
   ========================================================= */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad = n => String(n).padStart(2, '0');
const fmtSize = b => !b ? '0 Ko' : b < 1024*1024 ? Math.max(1, Math.round(b/1024)) + ' Ko' : b < 1024**3 ? (b/1024/1024).toFixed(1).replace('.', ',') + ' Mo' : (b/1024**3).toFixed(2).replace('.', ',') + ' Go';
const fmtDate = t => { const d = new Date(t); return `${pad(d.getDate())}/${pad(d.getMonth()+1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fmtTime = t => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
const fmtDur = s => `${Math.floor(s/60)}:${pad(Math.round(s%60))}`;
const MONTHS = ['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'];
const DAYS = ['dimanche','lundi','mardi','mercredi','jeudi','vendredi','samedi'];
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const fmtDay = t => { const d = new Date(t); return cap(`${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`); };
const monthKey = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth()+1)}`; };
const monthLabel = k => { const [y, m] = k.split('-'); return cap(`${MONTHS[+m-1]} ${y}`); };
const dayKey = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`; };
const plural = (n, w, wp) => `${n} ${n > 1 ? (wp || w + 's') : w}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const isFine = () => matchMedia('(hover:hover) and (pointer:fine)').matches;
// Appli native iOS (AltStore) : accès direct à la photothèque via window.TriNative
const NATIVE = !!(window.TriNative && window.TriNative.isNative);
const native = (type, payload) => NATIVE ? window.TriNative.call(type, payload || {}) : Promise.reject(new Error('Pas dans l’appli'));
const isPh = id => typeof id === 'string' && id.startsWith('ph:');
const phUrl = (kind, id, size) => `tri://app/ph/${kind}?id=${encodeURIComponent(id.slice(3))}${size ? '&s=' + size : ''}`;
const vibrate = ms => { try { if (!S.vibrate) return; if (NATIVE) native('haptic', { strong: ms > 20 }).catch(() => {}); else if (navigator.vibrate) navigator.vibrate(ms); } catch (e) {} };

const IC = {
  x: '<svg class="x" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M7 7l10 10M17 7 7 17"/></svg>',
  k: '<svg class="k" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
  chev: '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
  done: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M20 6 9 17l-5-5"/></svg>',
};
const svg = (p, fill) => `<svg viewBox="0 0 24 24" ${fill ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"'}>${p}</svg>`;

let toastT, toastFn;
function toast(msg, opt = {}) {
  const t = $('#toast'), a = $('#toastAct');
  $('#toastMsg').textContent = msg;
  toastFn = opt.fn || null;
  a.classList.toggle('hidden', !opt.action); a.textContent = opt.action || '';
  t.classList.add('show'); clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('show'), opt.ms || (opt.action ? 5000 : 2400));
}
$('#toastAct').addEventListener('click', () => { $('#toast').classList.remove('show'); if (toastFn) toastFn(); });

/* =========================================================
   Base locale (IndexedDB)
   ========================================================= */
const DB = (() => {
  let db = null;
  const reqP = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const tx = (stores, fn) => new Promise((res, rej) => {
    if (!db) return res();
    const t = db.transaction(stores, 'readwrite');
    t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    fn(t);
  });
  return {
    open: () => new Promise((res, rej) => {
      if (!window.indexedDB) return rej(new Error('IndexedDB indisponible'));
      const r = indexedDB.open('tri-galerie', 1);
      r.onupgradeneeded = () => { const d = r.result; for (const n of ['photos', 'blobs', 'albums', 'kv']) if (!d.objectStoreNames.contains(n)) d.createObjectStore(n, { keyPath: n === 'kv' ? 'k' : 'id' }); };
      r.onsuccess = () => { db = r.result; res(); };
      r.onerror = () => rej(r.error);
    }),
    ok: () => !!db,
    get: (store,k) => reqP(db.transaction(store).objectStore(store).get(k)),
    settings: () => new Promise((resolve,reject)=>{
      const rows=[],request=db.transaction('kv').objectStore('kv').openKeyCursor();
      request.onerror=()=>reject(request.error);
      request.onsuccess=()=>{
        const c=request.result;
        if(!c){resolve(rows);return}
        if(!/^(lot-|plan-)/.test(c.key)){
          const get=c.source.get(c.key);
          get.onsuccess=()=>{if(get.result)rows.push(get.result)};
          get.onerror=()=>reject(get.error);
        }
        c.continue();
      };
    }),
    all: store => db ? reqP(db.transaction(store).objectStore(store).getAll()) : Promise.resolve([]),
    put: (store, items) => tx([store], t => { const s = t.objectStore(store); [].concat(items).forEach(i => s.put(i)); }),
    del: (store, keys) => tx([store], t => { const s = t.objectStore(store); [].concat(keys).forEach(k => s.delete(k)); }),
    clear: stores => tx(stores, t => stores.forEach(s => t.objectStore(s).clear())),
  };
})();

/* =========================================================
   État
   ========================================================= */
const P = new Map();           // id -> photo
const byN = [];                // index numérique -> id (pour le DOM)
let order = [];                // ids triés date décroissante
const thumbs = new Map();      // id -> URL miniature
const files = new Map();       // id -> File (session en cours)
const origs = new Map();       // id -> Blob original stocké (option)
let albums = [];
let groups = [];               // [{ids, exact}]
let stats = { days: {} };
let pending = {};              // décisions restaurées pour des photos pas encore importées
const S = { sim: 10, burst: 6, blur: 40, dark: 40, bright: 220, keepOrig: false, vibrate: true, theme: 'auto', onboarded: false, nVideos: true, nLastScan: 0, goal: 30 };
let nCounter = 0;
let currentView = 'home', prevView = 'home';

function kvSave(k, v) { DB.put('kv', { k, v }).catch(() => {}); }
const saveSettings = () => kvSave('settings', S);
let statsT; const saveStats = () => { clearTimeout(statsT); statsT = setTimeout(() => kvSave('stats', stats), 500); };

const strip = p => { const o = {}; for (const k in p) if (k[0] !== '_') o[k] = p[k]; return o; };
const dirty = new Set(); let saveT;
function markDirty(id) { dirty.add(id); clearTimeout(saveT); saveT = setTimeout(flush, 250); }
function flush() {
  if (!dirty.size) return;
  const items = [...dirty].map(id => P.get(id)).filter(Boolean).map(strip);
  dirty.clear();
  DB.put('photos', items).catch(() => toast('Impossible d’enregistrer (stockage plein ?)'));
}
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
window.addEventListener('pagehide', flush);

function addRecord(rec) { rec._n = nCounter++; byN[rec._n] = rec.id; P.set(rec.id, rec); }

/* =========================================================
   Catégories et score
   ========================================================= */
const isImg = p => p.kind === 'image';
const isBlur = p => isImg(p) && !p.shot && p.sharp < S.blur;
const isDark = p => isImg(p) && !p.shot && (p.lum < S.dark || p.clipLo > 0.6);
const isBright = p => isImg(p) && !p.shot && (p.lum > S.bright || p.clipHi > 0.5);
const decided = p => p.status === 'keep' || p.status === 'trash';
function quality(p) {
  if (!isImg(p)) return 50;
  const sh = clamp(Math.log10(1 + p.sharp) / 3, 0, 1);
  const ex = 1 - Math.min(1, Math.abs(p.lum - 128) / 128) ** 2;
  const clip = 1 - Math.min(1, (p.clipLo + p.clipHi) * 2);
  const res = clamp(Math.log10(1 + p.w * p.h / 1e5) / 2, 0, 1);
  return Math.round(100 * (0.55 * sh + 0.2 * ex + 0.1 * clip + 0.15 * res));
}

/* Meilleure photo d'un groupe : score sur 100 (netteté 35, visages 25, exposition 20, favori 15, résolution 5).
   Sans info visage (version web, ou photo sans visage), ses 25 points vont à la netteté (+15) et à l'exposition (+10). */
function bestParts(p) {
  if (!isImg(p)) return { sh: 0, face: null, ex: 0, fav: 0, res: 0 };
  return {
    sh: clamp(Math.log10(1 + p.sharp) / 3, 0, 1),
    face: typeof p.face === 'number' && p.face >= 0 ? clamp(p.face, 0, 1) : null,
    ex: (1 - Math.min(1, Math.abs(p.lum - 128) / 128) ** 2) * (1 - Math.min(1, (p.clipLo + p.clipHi) * 2)),
    fav: p.fav ? 1 : 0,
    res: clamp(Math.log10(1 + p.w * p.h / 1e5) / 2, 0, 1),
  };
}
function bestScore(p) {
  const b = bestParts(p);
  return Math.round(b.face != null ? 35 * b.sh + 25 * b.face + 20 * b.ex + 15 * b.fav + 5 * b.res : 50 * b.sh + 30 * b.ex + 15 * b.fav + 5 * b.res);
}
// pourquoi celle-ci : le critère où elle devance le plus la suivante
function bestReason(g) {
  const a = P.get(g.ids[0]), b = g.ids[1] && P.get(g.ids[1]);
  if (!a || !b) return '';
  if (a.userBest) return 'ton choix';
  const A = bestParts(a), B = bestParts(b);
  const d = [['plus nette', 35 * (A.sh - B.sh)], ['yeux ouverts', A.face != null && B.face != null ? 25 * (A.face - B.face) : 0],
    ['mieux exposée', 20 * (A.ex - B.ex)], ['déjà en favori', 15 * (A.fav - B.fav)], ['plus grande', 5 * (A.res - B.res)]].sort((x, y) => y[1] - x[1]);
  return d[0][1] > 0.5 ? d[0][0] : 'la plus réussie';
}

/* =========================================================
   EXIF (JPEG)
   ========================================================= */
async function readExif(file) {
  const out = {};
  try {
    const buf = await file.slice(0, 196608).arrayBuffer();
    const v = new DataView(buf);
    if (v.byteLength < 4 || v.getUint16(0) !== 0xFFD8) return out;
    let off = 2;
    while (off + 4 < v.byteLength) {
      const marker = v.getUint16(off), len = v.getUint16(off + 2);
      if (marker === 0xFFE1 && off + 10 < v.byteLength && v.getUint32(off + 4) === 0x45786966) {
        const t = off + 10, le = v.getUint16(t) === 0x4949;
        const u16 = o => v.getUint16(t + o, le), u32 = o => v.getUint32(t + o, le);
        const str = (o, n) => { let s = ''; for (let i = 0; i < n && t + o + i < v.byteLength; i++) { const c = v.getUint8(t + o + i); if (!c) break; s += String.fromCharCode(c); } return s.trim(); };
        const ifd = (o, cb) => { const n = u16(o); for (let i = 0; i < n; i++) { const e = o + 2 + i * 12; cb(u16(e), u32(e + 4), e + 8); } };
        let exifPtr = 0;
        ifd(u32(4), (tag, count, vo) => {
          if (tag === 0x010F) out.make = str(count > 4 ? u32(vo) : vo, count);
          if (tag === 0x0110) out.model = str(count > 4 ? u32(vo) : vo, count);
          if (tag === 0x8769) exifPtr = u32(vo);
          if (tag === 0x0132 && !out.raw) out.raw = str(u32(vo), 19);
        });
        if (exifPtr) ifd(exifPtr, (tag, count, vo) => { if (tag === 0x9003) out.raw = str(u32(vo), 19); });
        const m = out.raw && out.raw.match(/(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/);
        if (m && +m[1] > 1970) out.date = new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
        break;
      }
      if ((marker & 0xFF00) !== 0xFF00) break;
      off += 2 + len;
    }
  } catch (e) {}
  return out;
}

/* =========================================================
   Analyse
   ========================================================= */
const cv = document.createElement('canvas');
const ctx = cv.getContext('2d', { willReadFrequently: true });
const THUMB = 480;
const toBlob = () => new Promise(r => cv.toBlob(b => r(b), 'image/jpeg', 0.78));

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode')); };
    img.src = url;
  });
}

async function analyzeImage(file, nativeThumb=false) {
  const exif = nativeThumb ? {} : await readExif(file);
  const { img, url } = await loadImage(file);
  const W = img.naturalWidth, H = img.naturalHeight;
  const s = Math.min(1, THUMB / Math.max(W, H));
  const w = Math.max(1, Math.round(W * s)), h = Math.max(1, Math.round(H * s));
  cv.width = w; cv.height = h;
  ctx.drawImage(img, 0, 0, w, h);
  URL.revokeObjectURL(url); img.src = '';
  const d = ctx.getImageData(0, 0, w, h).data;
  const g = new Float32Array(w * h);
  let sum = 0, lo = 0, hi = 0;
  for (let i = 0, j = 0; j < g.length; i += 4, j++) {
    const y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    g[j] = y; sum += y; if (y < 16) lo++; else if (y > 240) hi++;
  }
  // netteté : variance du laplacien
  let n = 0, m = 0, m2 = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const k = y * w + x, L = 4 * g[k] - g[k - 1] - g[k + 1] - g[k - w] - g[k + w];
    n++; const dl = L - m; m += dl / n; m2 += dl * (L - m);
  }
  // empreinte dHash 64 bits par moyenne de zones
  const gg = new Float32Array(72);
  for (let by = 0; by < 8; by++) {
    const y0 = Math.floor(by * h / 8), y1 = Math.max(y0 + 1, Math.floor((by + 1) * h / 8));
    for (let bx = 0; bx < 9; bx++) {
      const x0 = Math.floor(bx * w / 9), x1 = Math.max(x0 + 1, Math.floor((bx + 1) * w / 9));
      let s2 = 0, c = 0;
      for (let y = y0; y < y1 && y < h; y++) for (let x = x0; x < x1 && x < w; x++) { s2 += g[y * w + x]; c++; }
      gg[by * 9 + bx] = c ? s2 / c : 0;
    }
  }
  let h1 = 0, h2 = 0, bit = 0;
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const on = gg[y * 9 + x] > gg[y * 9 + x + 1] ? 1 : 0;
    if (bit < 32) h1 |= on << bit; else h2 |= on << (bit - 32);
    bit++;
  }
  const thumb = nativeThumb ? null : await toBlob();
  const name = file.name || '';
  const ratio = Math.max(W, H) / Math.min(W, H);
  const phoneRatio = (ratio > 2.05 && ratio < 2.25) || (ratio > 1.76 && ratio < 1.79) || (ratio > 1.32 && ratio < 1.34 && W > 1500);
  const isPng = /png/i.test(file.type) || /\.png$/i.test(name);
  const shot = /screenshot|capture d.?[ée]cran|screen ?shot/i.test(name) || (!exif.make && isPng && (phoneRatio || W <= 1600));
  return { w: W, h: H, lum: sum / g.length, clipLo: lo / g.length, clipHi: hi / g.length, sharp: n > 1 ? m2 / (n - 1) : 0,
    h1: h1 >>> 0, h2: h2 >>> 0, thumb, shot, make: exif.make ? `${exif.make} ${exif.model || ''}`.trim() : '',
    date: exif.date || file.lastModified || Date.now(), dateExif: !!exif.date };
}

function analyzeVideo(file) {
  return new Promise(resolve => {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.setAttribute('playsinline', '');
    const url = URL.createObjectURL(file);
    let done = false;
    const finish = async ok => {
      if (done) return; done = true;
      const W = v.videoWidth || 0, H = v.videoHeight || 0, dur = isFinite(v.duration) ? v.duration : 0;
      let thumb = null;
      if (ok && W) {
        const s = Math.min(1, THUMB / Math.max(W, H));
        cv.width = Math.round(W * s); cv.height = Math.round(H * s);
        try { ctx.drawImage(v, 0, 0, cv.width, cv.height); thumb = await toBlob(); } catch (e) {}
      }
      if (!thumb) {
        cv.width = 320; cv.height = 320; ctx.fillStyle = '#2c2c2e'; ctx.fillRect(0, 0, 320, 320);
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(130, 110); ctx.lineTo(130, 210); ctx.lineTo(215, 160); ctx.fill();
        thumb = await toBlob();
      }
      URL.revokeObjectURL(url); v.removeAttribute('src'); try { v.load(); } catch (e) {}
      resolve({ w: W, h: H, dur, thumb, lum: 128, clipLo: 0, clipHi: 0, sharp: 999, h1: 0, h2: 0, shot: false, make: '',
        date: file.lastModified || Date.now(), dateExif: false });
    };
    v.onloadeddata = () => { try { v.currentTime = Math.min(0.5, (v.duration || 1) / 3); } catch (e) { finish(true); } };
    v.onseeked = () => finish(true);
    v.onerror = () => finish(false);
    setTimeout(() => finish(true), 7000);
    v.src = url;
  });
}

async function hashFile(file) {
  try {
    if (!(window.crypto && crypto.subtle)) throw 0;
    const HEAD = 512 * 1024, TAIL = 64 * 1024;
    const buf = file.size <= HEAD + TAIL ? await file.arrayBuffer()
      : await new Blob([file.slice(0, HEAD), file.slice(file.size - TAIL)]).arrayBuffer();
    const dg = await crypto.subtle.digest('SHA-256', buf);
    return [...new Uint8Array(dg)].slice(0, 16).map(b => b.toString(16).padStart(2, '0')).join('') + '-' + file.size;
  } catch (e) { return `n${file.size}-${file.lastModified}`; }
}

/* =========================================================
   Import
   ========================================================= */
const isVideoFile = f => /^video\//.test(f.type) || /\.(mov|mp4|m4v|webm)$/i.test(f.name);
const isMedia = f => /^image\//.test(f.type) || isVideoFile(f) || /\.(jpe?g|png|heic|heif|webp|gif|bmp|avif)$/i.test(f.name);
let importing = false, cancelImport = false;

async function importFiles(list) {
  if (importing) { toast('Un import est déjà en cours'); return; }
  const fl = [...list].filter(isMedia);
  if (!fl.length) { waitingPicker(); toast('Aucune photo ou vidéo trouvée'); return; }
  importing = true; cancelImport = false;
  fi._armed = false; $('#videoInput')._armed = false;
  show('home');
  $('#progText').textContent = `${plural(fl.length, 'élément reçu', 'éléments reçus')}, analyse…`;
  $('#progCount').textContent = `0/${fl.length}`; $('#progBar').style.width = '0';
  $('#importCard').classList.add('hidden'); $('#progressCard').classList.remove('hidden');
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
  let added = 0, skipped = 0, failed = 0, i = 0;
  let batch = [], blobs = [];
  const t0 = performance.now(), total = fl.length;
  const save = async () => {
    if (!batch.length) return;
    try { await DB.put('photos', batch.map(strip)); await DB.put('blobs', blobs); }
    catch (e) { toast('Stockage plein : certaines photos ne seront pas gardées après fermeture'); }
    batch = []; blobs = [];
  };
  for (const f of fl) {
    if (cancelImport) break;
    i++;
    try {
      const sha = await hashFile(f);
      const id = `${sha}:${f.name}`;
      if (P.has(id)) { skipped++; files.set(id, f); }
      else {
        const kind = isVideoFile(f) ? 'video' : 'image';
        const a = kind === 'image' ? await analyzeImage(f) : await analyzeVideo(f);
        const thumb = a.thumb; delete a.thumb;
        const rec = Object.assign({ id, sha, name: f.name, size: f.size, type: f.type, kind, status: null, fav: false, albums: [], done: false, addedAt: Date.now() }, a);
        rec.q = quality(rec);
        if (pending[id]) { Object.assign(rec, pending[id]); delete pending[id]; }
        addRecord(rec); files.set(id, f);
        thumbs.set(id, URL.createObjectURL(thumb));
        batch.push(rec); blobs.push(S.keepOrig ? { id, thumb, orig: f } : { id, thumb });
        if (S.keepOrig) origs.set(id, f);
        added++;
      }
    } catch (e) { failed++; }
    if (batch.length >= 20) await save();
    if (i % 3 === 0 || i === total) {
      const per = (performance.now() - t0) / i, left = Math.round(per * (total - i) / 1000);
      $('#progText').textContent = `Analyse de ${plural(total, 'élément')}…`;
      $('#progCount').textContent = `${i}/${total}` + (left > 3 ? ` · ~${left > 90 ? Math.round(left / 60) + ' min' : left + ' s'}` : '');
      $('#progBar').style.width = (i / total * 100) + '%';
      await sleep(0);
    }
  }
  await save();
  kvSave('pending', pending);
  importing = false;
  $('#progressCard').classList.add('hidden');
  rebuild(); sw.built = false; renderAll();
  const parts = [`${plural(added, 'nouvelle photo', 'nouvelles photos')}`];
  if (skipped) parts.push(`${skipped} déjà importée(s)`);
  if (failed) parts.push(`${failed} illisible(s)`);
  toast(parts.join(' · '), { ms: 3500 });
}
$('#btnCancelImport').addEventListener('click', () => { if (importing) cancelImport = true; else waitingPicker(); });

/* =========================================================
   Doublons / similaires
   ========================================================= */
function pop32(x) { x -= (x >>> 1) & 0x55555555; x = (x & 0x33333333) + ((x >>> 2) & 0x33333333); return (((x + (x >>> 4)) & 0x0F0F0F0F) * 0x01010101) >>> 24; }
function rebuild() {
  order = [...P.values()].sort((a, b) => b.date - a.date).map(p => p.id);
  computeGroups();
}
// Split the visual fingerprint into four blocks. A match at distance t
// has at least one block with at most floor(t/4) differences.
async function nearbyImages(imgs,threshold,windowMs,join,current){
  const n=imgs.length,seen=new Int32Array(n),representatives=new Map();
  const maps=Array.from({length:4},()=>new Map());
  const masks=[0],radius=Math.floor(threshold/4);
  if(radius>=1)for(let i=0;i<16;i++){
    masks.push(1<<i);
    if(radius>=2)for(let j=0;j<i;j++)masks.push((1<<i)|(1<<j));
  }
  const unique=[],burst=new Map(),useIndex=radius<=2&&n>500;
  const distance=(a,b)=>pop32(a.h1^b.h1)+pop32(a.h2^b.h2);
  let start=performance.now(),first=0;
  for(let i=0;i<n;i++){
    if(i%16===0&&performance.now()-start>7){
      await sleep(0);if(!current())return false;start=performance.now();
    }
    const a=imgs[i];
    if(!Number.isFinite(a.h1)||!Number.isFinite(a.h2))continue;
    const key=a.h1+','+a.h2;
    if(representatives.has(key))join(i,representatives.get(key));
    else{
      representatives.set(key,i);
      if(useIndex){
        const bits=[a.h1&65535,a.h1>>>16,a.h2&65535,a.h2>>>16];
        for(let part=0;part<4;part++){
          const map=maps[part],word=bits[part];
          for(const mask of masks){
            const bucket=map.get(word^mask);
            if(!bucket)continue;
            for(const j of bucket){
              if(seen[j]===i+1)continue;
              seen[j]=i+1;
              if(distance(a,imgs[j])<=threshold)join(i,j);
            }
          }
          if(!map.has(word))map.set(word,[]);
          map.get(word).push(i);
        }
      }else for(const j of unique)if(distance(a,imgs[j])<=threshold)join(i,j);
      unique.push(i);
    }
    // Images arrive newest first. Only the last occurrence of a hash
    // matters inside the moving burst window.
    if(windowMs>0&&a.dateExif){
      while(first<i&&imgs[first].date-a.date>windowMs){
        const b=imgs[first],k=b.h1+','+b.h2;
        if(burst.get(k)===first)burst.delete(k);
        first++;
      }
      for(const j of burst.values())if(distance(a,imgs[j])<=threshold+8)join(i,j);
      burst.set(key,i);
    }
  }
  return current();
}
let groupingVersion=0, grouping=false;

async function computeGroups() {
  const version=++groupingVersion;
  grouping=true;groups=[];
  for(const p of P.values()){p._best=false;p._grp=-1;p._exact=false}

  const imgs = order.map(id => P.get(id)).filter(isImg);
  const n = imgs.length, parent = new Int32Array(n).map((_, i) => i);
  const find = i => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const uni = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent[rb] = ra; };
  const shaCount = new Map(), shaFirst = new Map();
  imgs.forEach((p,i)=>{
    if(!p.sha||isPh(p.id))return;
    shaCount.set(p.sha,(shaCount.get(p.sha)||0)+1);
    if(shaFirst.has(p.sha))uni(shaFirst.get(p.sha),i);else shaFirst.set(p.sha,i);
  });
  const active=()=>version===groupingVersion;
  if(!await nearbyImages(imgs,S.sim,S.burst*1000,uni,active)||!active())return;
  grouping=false;
  const map = new Map();
  imgs.forEach((p, i) => { const r = find(i); if (!map.has(r)) map.set(r, []); map.get(r).push(p); });
  for (const p of P.values()) { p._best = false; p._grp = -1; p._exact = (shaCount.get(p.sha) || 0) > 1; }
  groups = [...map.values()].filter(g => g.length > 1).map(g => {
    g.sort((a, b) => (b.userBest ? 1 : 0) - (a.userBest ? 1 : 0) || bestScore(b) - bestScore(a) || b.w * b.h - a.w * a.h);
    return { ids: g.map(p => p.id), exact: g.every(p => p._exact && p.sha === g[0].sha) };
  }).sort((a, b) => P.get(b.ids[0]).date - P.get(a.ids[0]).date);
  groups.forEach((g, gi) => g.ids.forEach((id, k) => { const p = P.get(id); p._grp = gi; p._best = k === 0; }));
  if (NATIVE) setTimeout(analyzeFaces,400);
  updateBadges();
  if(['home','dups'].includes(currentView)&&!importing&&!spLock)refreshView();
}
// Appli iPhone : qualité des visages pour les photos des groupes (une seule fois par photo, gardée en mémoire)
let facesBusy = false;
async function analyzeFaces() {
  if (facesBusy||document.hidden||spLock||importing||grouping) return;
  const todo = groups.flatMap(g => g.ids).filter(id => { const p = P.get(id); return p && isImg(p) && p.face === undefined && id.startsWith('ph:'); });
  if (!todo.length) return;
  facesBusy = true;
  try {
    for (let i = 0; i < todo.length; i += 12) {
      if(document.hidden||spLock||importing||grouping)break;
      const part = todo.slice(i, i + 12), r = await native('photos.faces', { ids: part.map(id => id.slice(3)) });
      const got = new Map((r.items || []).map(x => ['ph:' + x.id, x.q]));
      for (const id of part) { const p = P.get(id); if (p) { p.face = got.has(id) ? (got.get(id) >= 0 ? got.get(id) : null) : null; markDirty(id); } }
    }
    reorderGroups();
  } catch (e) { /* visages indisponibles : le score s'en passe */ }
  finally { facesBusy = false; }
}
function reorderGroups() {
  for (const g of groups) g.ids.sort((a, b) => { const A = P.get(a), B = P.get(b); return (B.userBest ? 1 : 0) - (A.userBest ? 1 : 0) || bestScore(B) - bestScore(A); });
  groups.forEach((g, gi) => g.ids.forEach((id, k) => { const p = P.get(id); p._grp = gi; p._best = k === 0; }));
  if (currentView === 'dups') renderDups();
}
const groupResolved = g => g.ids.every(id => decided(P.get(id)));
const groupExtra = () => groups.reduce((s, g) => s + g.ids.filter((id, i) => i > 0 && !decided(P.get(id))).length, 0);

/* =========================================================
   Piles
   ========================================================= */
// Seuil des « plus lourdes » : les 60 éléments les plus gros (photos et vidéos), recalculé quand la galerie change
let _heavy = { n: -1, min: Infinity };
function heavyMin() {
  if (_heavy.n === P.size) return _heavy.min;
  const sizes = [...P.values()].map(p => p.size || 0).filter(x => x > 0).sort((a, b) => b - a);
  _heavy = { n: P.size, min: sizes.length ? Math.max(sizes[Math.min(59, sizes.length - 1)], 1) : Infinity };
  return _heavy.min;
}
const BASE = {
  todo:   { label: 'Non triées', filter: p => !decided(p) },
  all:    { label: 'Toutes les photos', filter: () => true, review: true, lib: true },
  exact:  { label: 'Doublons identiques', filter: p => p._exact, burst: true },
  blur:   { label: 'Floues', filter: isBlur, order: 'quality', burst: true },
  dark:   { label: 'Trop sombres', filter: isDark, order: 'quality', burst: true },
  bright: { label: 'Surexposées', filter: isBright, order: 'quality', burst: true },
  shot:   { label: "Captures d'écran", filter: p => p.shot, burst: true },
  videos: { label: 'Vidéos (les plus lourdes)', filter: p => p.kind === 'video', order: 'size' },
  heavy:  { label: 'Les plus lourdes', filter: p => (p.size || 0) >= heavyMin(), order: 'size', review: true },
  later:  { label: 'Plus tard', filter: p => p.status === 'later', review: true },
  fav:    { label: 'Favoris', filter: p => p.fav, review: true },
  kept:   { label: 'Gardées', filter: p => p.status === 'keep', review: true },
  otd:    { label: 'Ce jour-là', filter: p => isOtd(p), order: 'date-asc' },
  live:   { label: 'Live Photos', filter: p => p.live && p.status !== 'trash' && !(p.noGain || {}).live && !spFailed(p, 'live'), order: 'size', review: true },
  jpg:    { label: 'Photos JPG et PNG', filter: p => isJpg(p) && !(p.noGain || {}).jpg && !spFailed(p, 'jpg'), order: 'size', review: true },
  bigvid: { label: 'Vidéos à compresser', filter: p => p.kind === 'video' && p.status !== 'trash' && (p.size || 0) > 20e6 && !(p.noGain || {}).bigvid && !spFailed(p, 'bigvid'), order: 'size', review: true },
  vault:  { label: 'Pour le coffre', filter: p => p.toVault, review: true },
  oldshot: { label: "Captures d'écran de plus de 6 mois", filter: p => TASTE.oldshot.is(p) && p.status !== 'trash', order: 'date-asc', review: true },
  msg:    { label: 'Photos reçues', filter: p => TASTE.msg.is(p) && p.status !== 'trash', review: true },
  shortvid: { label: 'Vidéos de moins de 3 s', filter: p => TASTE.shortvid.is(p) && p.status !== 'trash', review: true },
  burst:  { label: 'Rafales (hors meilleure)', filter: p => TASTE.burst.is(p) && p.status !== 'trash', review: true },
};
/* Goûts appris : seulement des compteurs par catégorie (garder / jeter), sur l'appareil.
   Une suggestion apparaît à partir de 20 décisions dont au moins 90 % pour jeter. Jamais de suppression sans validation. */
const SIX_MONTHS = 182 * 864e5;
const TASTE = {
  oldshot: { l: "captures d'écran de plus de 6 mois", is: p => p.shot && Date.now() - p.date > SIX_MONTHS, pile: 'oldshot' },
  blur: { l: 'photos floues', is: p => isBlur(p), pile: 'blur' },
  dark: { l: 'photos très sombres', is: p => isDark(p), pile: 'dark' },
  // ponytail: « reçue par messagerie » devinée (JPG sans appareil photo, recompressé ≤ 2560 px) ; affiner si de vraies photos s'y glissent
  msg: { l: 'photos reçues (WhatsApp…)', is: p => p.kind === 'image' && !p.shot && !p.make && /\.jpe?g$/i.test(p.name || '') && Math.max(p.w, p.h) <= 2560, pile: 'msg' },
  shortvid: { l: 'vidéos de moins de 3 secondes', is: p => p.kind === 'video' && (p.dur || 0) > 0 && p.dur < 3, pile: 'shortvid' },
  exact: { l: 'doublons exacts', is: p => p._exact && !p._best, pile: 'exact' },
  burst: { l: 'rafales (hors meilleure)', is: p => p._grp >= 0 && !p._best && !p._exact, pile: 'burst' },
};
const tastes = (() => { try { return Object.assign({ on: true, c: {}, no: {}, snooze: {} }, JSON.parse(localStorage.getItem('tri.tastes') || '{}')); } catch (e) { return { on: true, c: {}, no: {}, snooze: {} }; } })();
const saveTastes = () => { try { localStorage.setItem('tri.tastes', JSON.stringify(tastes)); } catch (e) {} };
function learn(p) {
  if (!tastes.on || !decided(p)) return;
  for (const [k, t] of Object.entries(TASTE)) if (t.is(p)) { const c = tastes.c[k] = tastes.c[k] || { keep: 0, trash: 0 }; c[p.status === 'trash' ? 'trash' : 'keep']++; }
}
const habit = k => { const c = tastes.c[k] || { keep: 0, trash: 0 }, n = c.keep + c.trash; return { n, trash: n ? c.trash / n : 0 }; };
function suggestion() {
  if (!tastes.on) return null;
  for (const [k, t] of Object.entries(TASTE)) {
    const h = habit(k);
    if (h.n < 20 || h.trash < 0.9 || (tastes.snooze[k] || 0) > Date.now()) continue;
    const list = [...P.values()].filter(p => t.is(p) && !decided(p) && !p.fav);
    if (list.length) return { k, t, h, list };
  }
  return null;
}
// « Ce jour-là » : même jour et même mois, les années d'avant
function isOtd(p, now = new Date()) { const d = new Date(p.date); return d.getDate() === now.getDate() && d.getMonth() === now.getMonth() && d.getFullYear() < now.getFullYear() && !decided(p); }
const isJpg = p => p.kind === 'image' && !p.live && p.status !== 'trash' && /\.(jpe?g|png)$/i.test(p.name || '');
function pileDef(key) {
  if (key.startsWith('m:')) { const k = key.slice(2); return { key, label: monthLabel(k), filter: p => monthKey(p.date) === k, order: 'date-asc', month: k }; }
  if (key.startsWith('a:')) { const aid = key.slice(2), a = albums.find(x => x.id === aid); return { key, label: a ? `${a.emoji} ${a.name}` : 'Album', filter: p => p.albums.includes(aid), review: true, album: a }; }
  return Object.assign({ key }, BASE[key] || BASE.todo);
}
const pileItems = def => order.map(id => P.get(id)).filter(def.filter);
function sortList(list, ord) {
  if (ord === 'date-asc') list.sort((a, b) => a.date - b.date);
  else if (ord === 'random') { for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; } }
  else if (ord === 'size') list.sort((a, b) => b.size - a.size);
  else if (ord === 'quality') list.sort((a, b) => a.q - b.q);
  else list.sort((a, b) => b.date - a.date);
  return list;
}
const ORDERS = [['date-desc', 'Plus récentes d’abord'], ['date-asc', 'Plus anciennes d’abord'], ['random', 'Aléatoire'], ['size', 'Les plus lourdes d’abord'], ['quality', 'Les moins bonnes d’abord (IA)']];

/* =========================================================
   Décisions + annulation
   ========================================================= */
const undoStack = [];
const ACT = {
  keep: p => { p.status = 'keep'; },
  trash: p => { p.status = 'trash'; },
  fav: p => { p.fav = true; p.status = 'keep'; },
  unfav: p => { p.fav = false; },
  later: p => { p.status = 'later'; },
  reset: p => { p.status = null; },
  vault: p => { p.toVault = true; p.status = 'keep'; },
};
function decide(ids, fn, opt = {}) {
  ids = [].concat(ids).filter(id => P.has(id));
  if (!ids.length) return null;
  const before = ids.map(id => { const p = P.get(id); return { id, status: p.status, fav: p.fav, albums: p.albums.slice() }; });
  ids.forEach(id => { const p = P.get(id); fn(p); p.decidedAt = Date.now(); markDirty(id); refreshTile(p); });
  if (NATIVE && (fn === ACT.fav || fn === ACT.unfav)) { const ph = ids.filter(isPh).map(id => id.slice(3)); if (ph.length) native('photos.favorite', { ids: ph, fav: fn === ACT.fav }).catch(() => {}); }
  const entry = { before, label: opt.label || '' };
  if (opt.undo !== false) { undoStack.push(entry); if (undoStack.length > 1000) undoStack.shift(); }
  if (opt.count) { const k = dayKey(); stats.days[k] = (stats.days[k] || 0) + ids.length; saveStats(); goalCheck(); ids.forEach(id => learn(P.get(id))); saveTastes(); }
  afterChange();
  return entry;
}
function undo() {
  const u = undoStack.pop();
  if (!u) return null;
  u.before.forEach(b => { const p = P.get(b.id); if (!p) return; p.status = b.status; p.fav = b.fav; p.albums = b.albums; markDirty(b.id); refreshTile(p); });
  afterChange();
  return u;
}
function undoToast(msg) { toast(msg, { action: 'Annuler', fn: () => { undo(); refreshView(); toast('Annulé'); } }); }

function tileCls(p) { return [p.status || '', p.fav ? 'fav' : ''].join(' '); }
function refreshTile(p) {
  $$(`.tile[data-n="${p._n}"]`).forEach(t => {
    t.classList.remove('trash', 'keep', 'later', 'fav');
    if (p.status) t.classList.add(p.status);
    if (p.fav) t.classList.add('fav');
  });
}
let afterT;
function afterChange() {
  updateBadges();
  clearTimeout(afterT);
  afterT = setTimeout(() => {
    if (currentView === 'home') renderHome();
    else if (currentView === 'trash') renderTrash();
    else if (currentView === 'dups') renderDupSummary();
    else if (currentView === 'pile') renderPileHeader();
    else if (currentView === 'albums') renderAlbums();
  }, 250);
}
function updateBadges() {
  let todo = 0, tr = 0;
  for (const p of P.values()) { if (!decided(p)) todo++; if (p.status === 'trash') tr++; }
  $('#bTodo').textContent = todo ? (todo > 999 ? '999+' : todo) : '';
  $('#bTrash').textContent = tr || '';
  const ex = groupExtra();
  $('#bDups').textContent = ex || '';
}

/* =========================================================
   Tuiles et grilles (rendu par morceaux)
   ========================================================= */
function tileHTML(p, extra = '') {
  return `<div class="tile ${tileCls(p)}" data-n="${p._n}">${extra}<img loading="lazy" decoding="async" src="${thumbs.get(p.id) || ''}" alt="">` +
    (p.kind === 'video' ? `<span class="vid">▶ ${fmtDur(p.dur || 0)}</span>` : '') +
    `<span class="favb">★</span><button class="putback" data-act="toggle" aria-label="Remettre cette photo">↺ Remettre</button></div>`;
}
const gridObservers = new WeakMap();
function renderGrid(container, list, byMonth) {
  const old = gridObservers.get(container); if (old) old.disconnect();
  container.innerHTML = '';
  container.dataset.ids = '';
  container._ids = list.map(p => p.id);
  let i = 0, curMonth = '', grid = null;
  const CH = 240;
  const more = () => {
    const end = Math.min(list.length, i + CH);
    let html = '';
    for (; i < end; i++) {
      const p = list[i];
      if (byMonth) {
        const mk = monthKey(p.date);
        if (mk !== curMonth) {
          if (html && grid) { grid.insertAdjacentHTML('beforeend', html); html = ''; }
          curMonth = mk;
          container.insertAdjacentHTML('beforeend', `<div class="month">${monthLabel(mk)}</div><div class="grid"></div>`);
          grid = container.lastElementChild;
        }
      } else if (!grid) { container.insertAdjacentHTML('beforeend', '<div class="grid"></div>'); grid = container.lastElementChild; }
      html += tileHTML(p);
    }
    if (html && grid) grid.insertAdjacentHTML('beforeend', html);
    const s = container.querySelector('.sentinel'); if (s) s.remove();
    if (i < list.length) { container.insertAdjacentHTML('beforeend', '<div class="sentinel"></div>'); io.observe(container.lastElementChild); }
  };
  const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) more(); }, { rootMargin: '600px' });
  gridObservers.set(container, io);
  more();
}

document.addEventListener('click', e => {
  const tile = e.target.closest('.tile[data-n]');
  if (!tile || e.target.closest('#viewer,#compare')) return;
  const p = P.get(byN[+tile.dataset.n]); if (!p) return;
  if (e.target.closest('[data-act="toggle"]')) { decide(p.id, ACT.reset); return; }   // seulement sur une photo jetée : la remettre
  const host = tile.closest('[data-host]');
  const ids = host && host._ids ? host._ids : [...(tile.parentElement.querySelectorAll('.tile[data-n]'))].map(t => byN[+t.dataset.n]);
  openViewer(ids, ids.indexOf(p.id));
});

/* =========================================================
   Navigation
   ========================================================= */
const TITLES = { home: 'Accueil', swipe: 'Trier', dups: 'Doublons', albums: 'Albums', trash: 'Corbeille', pile: '', guided: 'À supprimer', vault: 'Coffre' };
const SUB = { pile: true, guided: true, vault: true, space: true };
function show(v) {
  if (spLock && currentView==='space' && spState?.busy && v!=='space') return toast('Arrête le traitement avant de quitter');
  if (!SUB[v] && !SUB[currentView]) prevView = v;
  if (SUB[v] && !SUB[currentView]) prevView = currentView;
  currentView = v;
  $$('.view').forEach(s => s.classList.toggle('active', s.id === 'v-' + v));
  const tab = SUB[v] ? (v === 'guided' ? 'trash' : prevView) : v;
  $$('nav.tabs button').forEach(b => b.classList.toggle('active', b.dataset.v === tab));alignTabs();
  $('#btnBack').classList.toggle('hidden', !SUB[v]);
  if (TITLES[v]) $('#title').textContent = TITLES[v];
  window.scrollTo({ top: 0 });
  refreshView();
}
function refreshView() {
  const v = currentView;
  if (v === 'home') renderHome();
  else if (v === 'swipe') enterSwipe();
  else if (v === 'dups') renderDups();
  else if (v === 'albums') renderAlbums();
  else if (v === 'trash') renderTrash();
  else if (v === 'pile') renderPile();
  else if (v === 'guided') renderGuided();
  else if (v === 'vault') renderVault();
  else if (v === 'space') renderSpaceView();
}
$$('nav.tabs button').forEach(b => b.addEventListener('click', () => show(b.dataset.v)));
$('#btnBack').addEventListener('click', () => show(currentView === 'guided' ? 'trash' : prevView));
function renderAll() { updateBadges(); refreshView(); }

/* =========================================================
   Accueil
   ========================================================= */
function streakInfo() {
  let n = 0; const d = new Date();
  if (!stats.days[dayKey(d)]) d.setDate(d.getDate() - 1);
  while (stats.days[dayKey(d)]) { n++; d.setDate(d.getDate() - 1); }
  return { streak: n, today: stats.days[dayKey()] || 0 };
}
function renderHome() {
  if (NATIVE) renderPending();
  const has = P.size > 0;
  $('#homeContent').classList.toggle('hidden', !has);
  if (!importing) $('#importCard').classList.toggle('hidden', has);
  if (!has) return;
  const all = [...P.values()];
  const nDec = all.filter(decided).length, trash = all.filter(p => p.status === 'trash');
  const left = all.length - nDec;
  // héros : mosaïque de tes photos récentes en fond, place libérée en grand
  const covers=[];for(const id of order){if(P.get(id).status!=='trash'&&thumbs.get(id))covers.push(id);if(covers.length===6)break}
  $('#heroBg').innerHTML = covers.map(id => `<i style="background-image:url('${thumbs.get(id)}')"></i>`).join('');
  $('#heroFreed').textContent = fmtSize(stats.freed || 0);
  $('#sumTitle').textContent = left ? plural(left, 'photo à trier', 'photos à trier') : 'Tout est trié 🎉';
  $('#sumSub').textContent = trash.length ? ` · ${fmtSize(trash.reduce((s2, p) => s2 + p.size, 0))} prêts à libérer` : '';
  const st = streakInfo(), goal = S.goal || 30;
  $('#goalTxt').textContent = st.today >= goal ? `Objectif du jour atteint : ${st.today}/${goal} ✓` : `Objectif du jour : ${st.today}/${goal}`;
  $('#goalBar').style.width = Math.min(100, st.today / goal * 100) + '%';
  $('#streak').textContent = st.streak ? `🔥 ${st.streak} j` : '';
  $('#btnContinue').innerHTML = '<span>'+(left ? 'Continuer le tri' : 'Revoir mes photos')+'</span>';
  $('#btnContinue').disabled = false;

  // Ce jour-là
  const otd = all.filter(p => isOtd(p));
  if (otd.length) {
    const years = [...new Set(otd.map(p => new Date(p.date).getFullYear()))].sort((a, b) => b - a);
    const ago = new Date().getFullYear() - years[0];
    $('#otdCard').innerHTML = `<button class="otd" data-swipe="otd"><span class="otd-pics">${otd.slice(0, 3).map(p => `<img src="${thumbs.get(p.id) || ''}" alt="" loading="lazy">`).join('')}</span>
      <span class="otd-txt"><span class="otd-k">Ce jour-là</span><b>Il y a ${plural(ago, 'an')}</b><span class="muted small">${plural(otd.length, 'photo')} d’un ${new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })} (${years.join(', ')})</span></span>${IC.chev}</button>`;
  } else $('#otdCard').innerHTML = '';

  // Suggestion apprise (jamais de suppression sans validation)
  const sg = suggestion();
  $('#tasteCard').innerHTML = sg ? `<div class="taste"><div class="taste-k">Tri a remarqué</div>
    <p>Tu jettes presque toujours tes ${sg.t.l} (${Math.round(sg.h.trash * 100)} % sur ${sg.h.n} décisions). En trier <b>${sg.list.length}</b> maintenant ?</p>
    <div class="row"><button class="btn sm grow" data-pile="${sg.t.pile}">Les voir et trier</button><button class="btn secondary sm" data-taste-all="${sg.k}">Tout à la corbeille</button></div>
    <button class="taste-no" data-taste-no="${sg.k}">Non merci</button></div>` : '';

  // Gagner de la place (appli iPhone)
  renderSpace(all);

  // Nettoyage : cartes avec un aperçu des vraies photos ; les catégories vides sont regroupées
  const cnt = f => all.filter(f).length;
  const todoOf = f => all.filter(p => f(p) && !decided(p));
  const groupIds = groups.flatMap(g => g.ids.slice(1)).filter(id => P.has(id) && !decided(P.get(id)));
  const rows = [
    { k: 'dups', go: true, l: 'Photos similaires', ids: groupIds, n: groupExtra() },
    { k: 'exact', l: 'Doublons identiques', list: todoOf(BASE.exact.filter) },
    { k: 'shot', l: "Captures d'écran", list: todoOf(BASE.shot.filter) },
    { k: 'blur', l: 'Floues', list: todoOf(isBlur) },
    { k: 'dark', l: 'Trop sombres', list: todoOf(isDark) },
    { k: 'bright', l: 'Surexposées', list: todoOf(isBright) },
    { k: 'videos', l: 'Vidéos', list: todoOf(BASE.videos.filter) },
    { k: 'heavy', l: 'Les plus lourdes', list: todoOf(BASE.heavy.filter).sort((a, b) => b.size - a.size), size: true },
    { k: 'later', l: 'Plus tard', list: all.filter(BASE.later.filter) },
  ].map(r => { const ids = r.ids || r.list.map(p => p.id); return { ...r, ids, n: r.n ?? ids.length, bytes: ids.reduce((t, id) => t + ((P.get(id) || {}).size || 0), 0) }; });
  const full = rows.filter(r => r.n), empty = rows.filter(r => !r.n);
  $('#smartList').innerHTML = full.map(r => `<button class="ccard" ${r.go ? 'data-go="dups"' : `data-pile="${r.k}"`}>
      <span class="cpics">${r.ids.slice(0, 3).map(id => `<img src="${thumbs.get(id) || ''}" alt="" loading="lazy">`).join('')}</span>
      <span class="cbody"><b>${r.l}</b><span class="muted small">${r.n} · ${fmtSize(r.bytes)}</span></span></button>`).join('');
  $('#cleanZero').innerHTML = empty.length ? `<div class="clean-ok">✓ Déjà propre : ${empty.map(r => r.l.toLowerCase()).join(', ')}</div>` : '';

  // Mois (défilent sur le côté)
  const months = new Map();
  for (const id of order) {
    const p = P.get(id), k = monthKey(p.date);
    if (!months.has(k)) months.set(k, { k, n: 0, dec: 0, cover: id });
    const m = months.get(k); m.n++; if (decided(p)) m.dec++;
  }
  $('#months').innerHTML = [...months.values()].map(m => {
    const done = m.dec === m.n;
    return `<button class="mcard ${done ? 'finished' : ''}" data-swipe="m:${m.k}"><div class="cov-wrap"><img class="cover" src="${thumbs.get(m.cover) || ''}" alt="" loading="lazy"><span class="mname">${monthLabel(m.k)}</span></div>
      ${done ? '<span class="done">✓</span>' : ''}<div class="mbody"><div class="small muted">${done ? 'Terminé · ' + plural(m.n, 'photo') : `${m.n - m.dec} à trier sur ${m.n}`}</div><div class="progress ok"><div style="width:${m.dec / m.n * 100}%"></div></div></div></button>`;
  }).join('');

  const lib = [
    { k: 'all', l: 'Toutes les photos', n: all.length, c: '#0a7cff', i: '<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="9" cy="9" r="2"/><path d="m21 15-4-4-10 10"/>' },
    { k: 'fav', l: 'Favoris', n: cnt(BASE.fav.filter), c: '#ffb800', i: '<path d="M12 2.8l2.8 5.7 6.3.9-4.6 4.4 1.1 6.3L12 17.1l-5.6 3 1.1-6.3L2.9 9.4l6.3-.9z"/>', fill: true },
    { k: 'kept', l: 'Gardées', n: cnt(BASE.kept.filter), c: '#34c759', i: '<path d="M20 6 9 17l-5-5"/>' },
  ];
  $('#libList').innerHTML = lib.map(r => `<button class="lrow" data-pile="${r.k}"><span class="ic" style="background:${r.c}">${svg(r.i, r.fill)}</span><span class="lbl">${r.l}</span><span class="cnt">${r.n}</span>${IC.chev}</button>`).join('')
    + (NATIVE ? `<button class="lrow" data-go="vault"><span class="ic" style="background:#1c1c1e">${svg('<rect x="4" y="10" width="16" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>')}</span><span class="lbl">Coffre privé</span><span class="cnt">${cnt(BASE.vault.filter) ? cnt(BASE.vault.filter) + ' à ranger' : ''}</span>${IC.chev}</button>` : '');
}

/* =========================================================
   Gagner de la place (appli iPhone) : Live Photos, HEIC, vidéos
   ========================================================= */
const SPACE = {
  live: { title: 'Live Photos → photos fixes', ic: '◎', est: p => 1.6e6, how: 'Vérifie les couleurs, la date, la localisation, les favoris et les albums dans Photos.', call: 'photos.liveToStill' },
  jpg: { title: 'JPG et PNG → HEIC', ic: 'H', est: p => (p.size || 0) * 0.45, how: 'Vérifie les couleurs, la date, la localisation, les favoris et les albums dans Photos.', call: 'photos.toHEIC' },
  bigvid: { title: 'Compresser les vidéos lourdes', ic: '▶', est: p => (p.size || 0) * 0.5, how: 'Vérifie les couleurs, la date, la localisation, les favoris et les albums dans Photos.', call: 'photos.compressVideos' },
};
function renderSpace(all) {
  if (!NATIVE) { $('#spaceSec').innerHTML = ''; return; }
  const rows = Object.entries(SPACE).map(([k, d]) => { const list = all.filter(BASE[k].filter); return { k, d, n: list.length, gain: list.reduce((t, p) => t + d.est(p), 0) }; }).filter(r => r.n);
  if (!rows.length) { $('#spaceSec').innerHTML = ''; return; }
  const total = rows.reduce((t, r) => t + r.gain, 0);
  $('#spaceSec').innerHTML = `<div class="section-title"><span>Gagner de la place</span><span class="muted small" style="flex:none;text-transform:none;letter-spacing:0">environ ${fmtSize(total)}</span></div>
    <div class="list">${rows.map(r => `<button class="lrow" data-space="${r.k}"><span class="ic sp">${r.d.ic}</span><span class="lbl">${r.d.title}<span class="muted small" style="display:block">${plural(r.n, 'élément')} – environ ${fmtSize(r.gain)} à gagner</span></span>${IC.chev}</button>`).join('')}</div>`;
}
let spState = null;
const SPACE_SHORT = {live:'La photo fixe perd le mouvement et le son.',jpg:'La conversion HEIC peut modifier la qualité ou la transparence.',bigvid:'La compression peut réduire la définition et modifier le HDR.'};
function spaceSheet(k, subset) {
  if (spLock || importing) return toast("Optimisation en cours");
  const list = (subset || [...P.values()].filter(BASE[k].filter)).filter(p=>!spRecorded.has(p.id));
  if (!list.length) return toast('Vérifie les copies en attente');
  spState = { k, list, chosen: new Set(list.map(p => p.id)), busy: false };
  TITLES.space = k === 'bigvid' ? 'Vidéos' : k === 'live' ? 'Live Photos' : 'Photos JPG';
  show('space');
}
function renderSpaceView() {
  if (!spState) { show('home'); return; }
  const { k, list } = spState, d = SPACE[k];
  $('#spHead').innerHTML = `<h2>${d.title}</h2><p>${SPACE_SHORT[k]}</p>
    <details><summary>En savoir plus</summary><p>${d.how}</p><p>Garde Tri ouvert. Cette interface crée des copies. Sans validation du moteur iOS, les originaux restent en place et les copies occupent de l’espace. Après une suppression, les éléments dans « Supprimés récemment » peuvent encore occuper du stockage.</p></details>`;
  const {chosen,offset=0}=spState;
  if(list.length>120)$('#spHead').insertAdjacentHTML('beforeend',`<div class="row sp-pages">
    <button class="btn secondary" data-offset="${offset-120}" ${offset===0?'disabled':''}>Précédents</button>
    <span>${offset+1}–${Math.min(offset+120,list.length)}</span>
    <button class="btn secondary" data-offset="${offset+120}" ${offset+120>=list.length?'disabled':''}>Suivants</button></div>`);
  $('#spGrid').innerHTML = list.slice(offset,offset+120).map(p => `<button class="tile pick ${chosen.has(p.id)?"on":""}" data-pk="${esc(p.id)}" aria-pressed="${chosen.has(p.id)}"><img src="${thumbs.get(p.id) || ''}" alt="" loading="lazy" decoding="async">${p.kind === 'video' ? `<span class="pick-dur">${fmtSize(p.size || 0)}</span>` : ''}<span class="pick-dot">${chosen.has(p.id)?'✓':''}</span></button>`).join('');
  spSync();
}
function spSync() {
  const { k, list, chosen } = spState, d = SPACE[k];
  const sel = list.filter(p => chosen.has(p.id)), n = sel.length, g = sel.reduce((t, p) => t + d.est(p), 0);
  $('#spSel').innerHTML = `<span><b>${n}</b> sur ${list.length} – <b>~${fmtSize(g)}</b> à gagner</span><button id="spAll">${n === list.length ? 'Tout décocher' : 'Tout cocher'}</button>`;
  const noun = k === 'bigvid' ? plural(n, 'vidéo') : plural(n, 'photo');
  if(spState.busy)return;
  $('#spBarWrap').innerHTML = k === 'bigvid' ? `<div class="sp-two"><button class="btn" data-sprun="0" ${n ? '' : 'disabled'}>Compresser ${noun}<small>Normale – conseillée</small></button><button class="btn secondary" data-sprun="1" ${n ? '' : 'disabled'}>Plus léger<small>Un peu moins net</small></button></div>`
    : `<button class="btn block" data-sprun="0" ${n ? '' : 'disabled'}>${k === 'live' ? 'Alléger' : 'Convertir'} ${noun}</button>`;
}
document.addEventListener('click', e => {
  if (currentView !== 'space' || !spState) return;
  if (spLock && !e.target.closest('#spStop')) return;
  const page=e.target.closest('[data-offset]');
  if(page && !page.disabled){spState.offset=Number(page.dataset.offset);renderSpaceView();window.scrollTo(0,0);return}
  const t = e.target.closest('[data-pk]');
  if (t) { const id = t.dataset.pk, on = !spState.chosen.has(id); on ? spState.chosen.add(id) : spState.chosen.delete(id); t.classList.toggle('on', on); t.setAttribute('aria-pressed', on); t.querySelector('.pick-dot').textContent = on ? '✓' : ''; spSync(); return; }
  if (e.target.closest('#spAll')) { const all = spState.chosen.size !== spState.list.length; spState.list.forEach(p => all ? spState.chosen.add(p.id) : spState.chosen.delete(p.id)); $$('#spGrid .pick').forEach(x => { x.classList.toggle('on', all); x.setAttribute('aria-pressed', all); x.querySelector('.pick-dot').textContent = all ? '✓' : ''; }); spSync(); return; }
  if (e.target.closest('#spStop')) { spState.stop = true; $('#spStop').textContent = 'Arrêt…'; return; }
  const b = e.target.closest('#spBarWrap [data-sprun]'); if (b && !b.disabled) runSpace(spState.k, spState.list.filter(p => spState.chosen.has(p.id)), b.dataset.sprun === '1');
});
const spFailed = (p, k) => ((p.spFail || {})[k] || 0) > Date.now() - 7 * 864e5;
const fmtLeft = ms => { const m = Math.round(ms / 60000); return m < 1 ? 'moins d’une minute' : m < 60 ? `environ ${m} min` : `environ ${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; };
let spLock=false, spRevision=0, spRecorded=new Set();
const spKey='tri.space.history.2';
const spStages={fetch:'Récupération de l’original · iCloud si nécessaire',convert:'Conversion',verify:'Vérification du fichier',save:'Enregistrement dans Photos',read:'Relecture de la copie',confirm:'Confirmation dans Photos'};
const spErrors={
  access:'Accès insuffisant. Autorise Tri dans Réglages › Photos.',
  unavailable:'Original ou copie inaccessible. Vérifie les éléments visibles dans Photos.',
  offline:'Connexion indisponible. Reconnecte-toi puis réessaie.',
  cloud:'Récupération impossible. Ouvre le média dans Photos et vérifie iCloud.',
  storage:'Espace insuffisant pour la copie temporaire. Libère du stockage.',
  format:'Format ou caractéristique non pris en charge. Conserve cet original.',
  conversion:'Conversion impossible. Vérifie la lecture et le format du média.',
  save:'Photos a refusé la copie. Vérifie les autorisations et le stockage.',
  verify:'La copie ou ses propriétés ne sont pas vérifiables. Compare les médias dans Photos.',
  interrupted:'Traitement interrompu. Reviens dans Tri pour reprendre.',
  pending:'Une opération est déjà enregistrée. Vérifie les copies en attente.',
  cancelled:'Suppression non confirmée. Vérifie Photos avant de réessayer.',
  timeout:'Délai dépassé. Télécharge l’original dans Photos puis réessaie.',
  journal:'Journal local indisponible. Vérifie le stockage et les copies dans Photos.',
  unknown:'Réponse iOS incomplète. Vérifie Photos avant toute nouvelle tentative.'
};
function spHistory(){return JSON.parse(localStorage.getItem(spKey)||'[]')}
function spStore(j){
  const rows=spHistory().filter(x=>x.job!==j.job);
  const old=rows.splice(19);
  localStorage.setItem(spKey,JSON.stringify([j,...rows]));
  for(const x of old) DB.del('kv',['plan-'+x.job,...Array.from({length:Math.ceil(x.total/100)},(_,i)=>'lot-'+x.job+'-'+i)]).catch(()=>{});
}
function spCounts(j){
  return `${j.done}/${j.total} traités · ${Math.floor(100*j.done/j.total)} % · ${j.copies} vérifiés · ${j.failed} échecs · ${j.skip} sans gain`;
}
let pendingRequest;
async function spPending(){
  if(!pendingRequest)pendingRequest=native('space.pending').finally(()=>{pendingRequest=null});
  const p=await pendingRequest;
  if(p?.version!==2 || !Array.isArray(p.pairs) || p.count!==p.pairs.length) throw Error(p?.error||'unknown');
  return p;
}
function spOutcome(id,r){
  if(r?.error) return {error:Object.prototype.hasOwnProperty.call(spErrors,r.error)?r.error:'unknown'};
  const {before,after}=r||{};
  if(!Number.isSafeInteger(before)||before<=0||!Number.isSafeInteger(after)||after<=0) throw Error('unknown');
  if(r.noGain?.length===1 && r.noGain[0]===id && !r.created) return {before,after,skip:true};
  if(r.created!==1||!r.new||r.new===id||after>=before) throw Error('unknown');
  return {before,after,copy:r.new};
}
function spListen(draw){
  const handler=e=>{
    const phase=e.detail?.data?.phase;
    if(e.detail?.name==='space' && phase) draw(spStages[phase]||phase.replace('review','Relecture avant suppression'));
  };
  window.addEventListener('tri-native',handler);
  return ()=>window.removeEventListener('tri-native',handler);
}
async function runSpace(k,list,strong){
  if(importing||spLock||!spState||!list.length)return;
  spLock=true;
  const state=spState, ids=[...new Set(list.map(p=>p.id))], start=Date.now();
  const j={job:String(start),date:start,k,strong,total:ids.length,done:0,copies:0,skip:0,failed:0,potential:0,saved:0,errors:{},status:'Interrompue'};
  const samples=[];
  function estimate(){
    if(samples.length<4||j.done<12||j.done>=j.total||k==='bigvid')return '';
    const avg=samples.reduce((a,b)=>a+b,0)/samples.length;
    const spread=Math.sqrt(samples.reduce((v,t)=>v+(t-avg)**2,0)/samples.length);
    return avg>0&&spread/avg<.65?' · '+fmtLeft(avg*(j.total-j.done)):'';
  }
  const draw=phase=>{
    const bar=$('#spBar'), label=$('#spTxt');
    if(bar){bar.style.transform='scaleX('+j.done/j.total+')';bar.parentElement.setAttribute('aria-valuenow',Math.floor(j.done*100/j.total))}
    const eta=estimate();
    if(label)label.textContent=phase+' · '+spCounts(j)+eta+' · '+fmtSize(j.potential)+' potentiels';
  };
  let finishBar;
  const remove=spListen(draw);
  let page=[],persisted=true;
  try{
    state.busy=true; state.stop=false;finishBar=MorphingProgressButton($('#spBarWrap'),strong);draw('Analyse');
    if(!DB.ok()||ids.some(id=>!isPh(id)))throw Error('journal');
    const pending=await spPending();
    const recorded=new Set(pending.pairs.flatMap(p=>['ph:'+p.old,'ph:'+p.new]));
    if(ids.some(id=>recorded.has(id)))throw Error('pending');
    await DB.put('kv',{k:'plan-'+j.job,v:ids});
    spStore(j);
    await native('keepAwake',{on:true});
    const max=k==='bigvid'||pending.batch!==6?1:k==='live'?3:6;
    let width=max,offline=0;
    while(j.done<ids.length){
      if(state.stop||document.hidden){j.status=state.stop?'Arrêt demandé':'Interrompue';break}
      const batch=ids.slice(j.done,j.done+Math.min(width,100-j.done%100)).map(key=>key.slice(3));
      const begin=performance.now();
      j.inFlight=batch.length;spStore(j);draw('Analyse');
      const send=items=>native('space.lot',{mode:k,ids:items,strong,job:j.job});
      const answer=await send(batch);
      if(!answer?.items&&batch.length>1)throw Error(answer?.error||'unknown');
      let stop=false,issues=0;
      if(j.done%100===0)page=[];
      for(const id of batch){
        let r=answer?.items?answer.items[id]:answer;
        if(['cloud','offline','timeout'].includes(r?.error)&&!document.hidden&&!state.stop&&issues===0&&offline===0){
          draw('Nouvelle tentative');await sleep(600);
          if(!document.hidden&&!state.stop){const retry=await send([id]);r=retry?.items?retry.items[id]:retry}
        }
        const row=spOutcome(id,r);
        if(row.error){issues++;j.failed++;j.errors[row.error]=(j.errors[row.error]||0)+1}
        else if(row.skip){
          j.skip++;const p=P.get('ph:'+id);
          if(p){p.noGain={...p.noGain,[k]:1};markDirty(p.id)}
        }else{j.copies++;j.potential+=row.before-row.after}
        offline=row.error==='offline'?offline+1:0;
        if(offline>=3||['access','storage','journal','interrupted','unknown','pending'].includes(row.error))stop=true;
        page.push(row);
      }
      await DB.put('kv',{k:'lot-'+j.job+'-'+Math.floor(j.done/100),v:page});
      j.done+=batch.length;j.inFlight=0;
      const elapsed=performance.now()-begin;
      if(!issues){samples.push(elapsed/batch.length);if(samples.length>10)samples.shift()}
      else samples.length=0;
      width=issues||elapsed>12000?1:Math.min(max,width+1);
      spStore(j);draw('Bilan');
      if(stop)break;
    }
    if(j.done===j.total)j.status=j.failed?'Terminé avec erreurs':'Traitement terminé';
  }catch(e){j.issue=Object.prototype.hasOwnProperty.call(spErrors,e.message)?e.message:'journal'}
  finally{
    remove();native('keepAwake',{on:false}).catch(()=>{});
    try{spStore(j)}catch{persisted=false}
    await finishBar?.(j);
    spState=null;spLock=false;show('home');spReport(j,persisted);
  }
}
async function spDetails(j){
  const ids=(await DB.get('kv','plan-'+j.job))?.v||[];
  const results=[];
  for(let i=0;i<Math.ceil(j.done/100);i++){
    const block=await DB.get('kv','lot-'+j.job+'-'+i);
    if(!block)throw Error('journal');
    results.push(...block.v);
  }
  return {ids,results};
}
function spReport(j,persisted=true){
  const diagnostic={mode:j.k,strong:j.strong,total:j.total,treated:j.done,verified:j.copies,failed:j.failed,skipped:j.skip,errors:j.errors,issue:j.issue};
  openSheet(`<h3>${esc(j.status)}</h3><p>${SPACE[j.k].title} · ${new Date(j.date).toLocaleString('fr-FR')}</p>
    <p>${spCounts(j)}</p><p>Gain potentiel initial · ${fmtSize(j.potential)}<br>Après suppression confirmée · ${fmtSize(j.saved)}</p>
    <p>${j.saved?'Les originaux peuvent encore occuper de la place dans « Supprimés récemment ».':'Aucune suppression des originaux confirmée dans ce bilan.'} Espace réellement disponible non mesuré.</p>
    ${j.inFlight?'<p>Dernier lot sans réponse. Vérifie Photos avant de reprendre.</p>':''}
    ${persisted?'':'<p>Historique non enregistré.</p>'}
    ${j.issue?'<p>'+esc(spErrors[j.issue])+'</p>':''}
    ${Object.entries(j.errors).map(([k,n])=>'<p>'+n+' · '+esc(spErrors[k])+'</p>').join('')}
    <div id="spItems"></div><details><summary>Diagnostic local</summary><pre style="white-space:pre-wrap">${esc(JSON.stringify(diagnostic,null,2))}</pre>
    <button class="btn secondary block" id="spExport">Exporter sans identifiants</button></details>
    <button class="btn plain block" data-close>Fermer</button>`);
  $('#spExport').onclick=()=>offerFile(new Blob([JSON.stringify(diagnostic,null,2)],{type:'application/json'}),'diagnostic-tri.json');
  const box=$('#spItems');
  spDetails(j).then(({ids,results})=>{
    const retry=ids.filter((id,i)=>results[i]?.error&&!['format','verify','pending','unknown','journal'].includes(results[i].error));
    const resume=ids.slice(j.done+Number(j.inFlight||0));
    const choose=keys=>{
      const list=keys.map(id=>P.get(id)).filter(p=>p&&BASE[j.k].filter(p));
      if(!list.length)return toast('Aucun original disponible');
      closeSheet();spaceSheet(j.k,list);
    };
    const page=(i=0)=>{
      box.innerHTML=`${retry.length?'<button class="btn block" data-retry>Réexaminer les échecs</button>':''}
        ${resume.length?'<button class="btn secondary block" data-resume>Reprendre les éléments non traités</button>':''}
        <details><summary>Fichiers · ${results.length}</summary>${results.slice(i,i+25).map((r,n)=>`<p>${esc(P.get(ids[i+n])?.name||'Média '+(i+n+1))} · ${r.error?esc(spErrors[r.error]):fmtSize(r.before)+' → '+fmtSize(r.after)+(r.skip?' · sans gain':' · vérifié')}</p>`).join('')}
        ${i?'<button class="btn plain" data-prev>Précédents</button>':''}${i+25<results.length?'<button class="btn plain" data-next>Suivants</button>':''}</details>`;
      box.onclick=e=>{
        if(e.target.closest('[data-retry]'))choose(retry);
        if(e.target.closest('[data-resume]'))choose(resume);
        if(e.target.closest('[data-next],[data-prev]')){page(i+(e.target.closest('[data-next]')?25:-25));box.querySelector('details').open=true}
      };
    };page();
  }).catch(()=>{box.textContent=spErrors.journal});
}
async function spFinish(pairs,undo){
  if(spLock||importing||!pairs.length)return;
  spLock=true;
  openSheet('<h3>Vérification dans Photos</h3><p id="spPhase" role="status">Lecture des identifiants…</p>');
  const draw=text=>{const el=$('#spPhase');if(el)el.textContent=text};
  const remove=spListen(draw);
  let confirmed=false,message='';
  try{
    await native('keepAwake',{on:true});
    const carry=pairs.map(pair=>{
      const p=P.get('ph:'+pair.old);
      return p?{id:'ph:'+pair.new,status:p.status,albums:[...p.albums],fav:p.fav,toVault:p.toVault}:null;
    }).filter(Boolean);
    const r=await native(undo?'space.undo':'space.finish',{ids:pairs.map(p=>p.new),confirmed:true});
    const gain=undo?0:pairs.reduce((n,p)=>n+p.before-p.after,0);
    if(!r?.done||r.count!==pairs.length||r.saved!==gain)throw Error(r?.error||'unknown');
    confirmed=true;
    const j=spHistory().find(x=>x.job===pairs[0].job);
    if(j){j.saved+=gain;j.status=undo?'Copies retirées':'Suppression confirmée';spStore(j)}
    if(!undo){
      stats.freed=(stats.freed||0)+gain;stats.converted=(stats.converted||0)+r.count;saveStats();
      await DB.put('kv',{k:'space-transfer-'+pairs[0].job,v:carry});
    }
    draw('Actualisation de la photothèque');
    closeSheet();
    const refreshed=await importNative({quiet:true,optimisation:true});
    if(!undo){await spTransfer(pairs[0].job,carry);reorderGroups()}
    message=undo?'Copies retirées.':fmtSize(gain)+' de différence après suppression. Les originaux peuvent rester dans « Supprimés récemment ».';
    if(!refreshed)message+=' Actualisation incomplète. Relance l’analyse.';
  }catch(e){message=(confirmed?'Suppression confirmée. Actualisation à vérifier. ':'')+(spErrors[e.message]||spErrors.unknown)}
  finally{
    remove();native('keepAwake',{on:false}).catch(()=>{});spLock=false;
    renderAll();renderPending();
    openSheet('<h3>Bilan</h3><p>'+esc(message)+'</p><button class="btn block" data-close>Fermer</button>');
  }
}
async function spTransfer(job,carry){
  const remaining=[];
  for(const {id,...choices} of carry){
    const p=P.get(id);
    if(!p){remaining.push({id,...choices});continue}
    if(!p.status && choices.status!=='trash'){Object.assign(p,choices);markDirty(id)}
  }
  await DB.put('photos',carry.map(c=>P.get(c.id)).filter(Boolean).map(strip));
  if(remaining.length)await DB.put('kv',{k:'space-transfer-'+job,v:remaining});
  else await DB.del('kv','space-transfer-'+job);
}
async function renderPending(){
  const el=$('#pendCard');if(!el||!NATIVE)return;
  const rev=++spRevision;
  if(spLock){el.innerHTML='<p>Optimisation en cours. Garde Tri ouvert.</p>';return}
  let rows=[];
  try{rows=spHistory()}catch{el.textContent=spErrors.journal;return}
  el.innerHTML=rows.length?'<button class="btn secondary block" id="spHistory">Historique des optimisations</button>':'';
  if(rows.length)$('#spHistory').onclick=()=>{
    openSheet('<h3>Optimisations récentes</h3>'+rows.map((j,i)=>`<button class="lrow" data-report="${i}"><span class="lbl">${SPACE[j.k].title}<small style="display:block">${new Date(j.date).toLocaleString('fr-FR')} · ${esc(j.status)}</small></span></button>`).join(''));
    $('#sheet').onclick=e=>{const b=e.target.closest('[data-report]');if(b)spReport(rows[Number(b.dataset.report)])};
  };
  let p;
  try{p=await spPending()}catch(e){
    if(rev===spRevision&&!spLock)el.insertAdjacentHTML('beforeend','<p>État des copies indisponible. Actualise avant de continuer.</p>');
    return;
  }
  if(rev!==spRevision||spLock)return;
  spRecorded=new Set(p.pairs.flatMap(x=>['ph:'+x.old,'ph:'+x.new]));
  if(!p.count)return;
  const groups=new Map();
  for(const pair of p.pairs){
    if(!pair.verified)continue;
    if(!groups.has(pair.job))groups.set(pair.job,[]);
    groups.get(pair.job).push(pair);
  }
  const unknown=p.pairs.filter(x=>!x.verified).length;
  if(unknown)el.insertAdjacentHTML('beforeend',`<p>${unknown} copie(s) sans validation. Suppression bloquée. Vérifie les originaux dans Photos.</p><button class="btn secondary block" id="spRecover">Revérifier les copies identifiées</button>`);
  if(unknown)$('#spRecover').onclick=async()=>{
    if(spLock)return;
    spLock=true;
    try{const r=await native('space.pending',{recover:true});if(r.error)throw Error(r.error)}
    catch{toast(spErrors.verify)}
    finally{spLock=false;renderPending()}
  };
  for(const pairs of groups.values()){
    const gain=pairs.reduce((s,x)=>s+x.before-x.after,0);
    const card=document.createElement('div');card.className='taste';
    card.innerHTML=`<b>${pairs.length} copie(s) vérifiée(s) · ${fmtSize(gain)} potentiels</b>
      <p>Vérifie dans Photos le son, le HDR, les couleurs, les albums, les favoris et la localisation. Les retouches et certaines métadonnées peuvent être perdues.</p>
      <button class="btn block" data-finish>Vérifier et supprimer les originaux</button>
      <button class="btn secondary block" data-undo>Retirer les copies</button>`;
    card.onclick=e=>{
      if(!e.target.closest('[data-finish],[data-undo]')||spLock)return;
      const undo=!!e.target.closest('[data-undo]');
      confirmSheet(undo?'Retirer les copies ?':'Supprimer les originaux ?',`${pairs.length} ${undo?'copies':'originaux'} seront déplacés dans « Supprimés récemment ». ${undo?'Conserve les originaux.':'Les Live Photos perdent le mouvement et le son. Vérifie les copies avant de confirmer.'}`,'Continuer avec iOS',()=>spFinish(pairs,undo));
    };
    el.appendChild(card);
  }
}

/* =========================================================
   Objectif du jour et statistiques
   ========================================================= */
function statsSheet() {
  const days = stats.days || {}, st = streakInfo(), goal = S.goal || 30;
  const total = Object.values(days).reduce((t, n) => t + n, 0);
  let best = 0, run = 0; const keys = Object.keys(days).sort();
  for (let i = 0; i < keys.length; i++) { const prev = i && new Date(keys[i]) - new Date(keys[i - 1]) <= 864e5 * 1.5; run = prev ? run + 1 : 1; best = Math.max(best, run); }
  const last = [...Array(14)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() - 13 + i); return { k: dayKey(d), n: days[dayKey(d)] || 0, l: 'DLMMJVS'[d.getDay()] }; });
  const max = Math.max(goal, ...last.map(x => x.n));
  openSheet(`<h3 style="margin:4px 0 12px">Tes progrès</h3>
    <div class="stats-grid">
      <div><b>${fmtSize(stats.freed || 0)}</b><span>libérés</span></div>
      <div><b>${total}</b><span>photos triées</span></div>
      <div><b>${st.streak} j</b><span>série en cours</span></div>
      <div><b>${best} j</b><span>meilleure série</span></div>
    </div>
    <div class="section-title" style="margin-top:16px"><span>14 derniers jours</span></div>
    <div class="bars" role="img" aria-label="Photos triées par jour sur 14 jours">${last.map(x => `<div class="bar ${x.n >= goal ? 'hit' : ''}" title="${x.k} : ${x.n}"><i style="height:${Math.max(3, x.n / max * 100)}%"></i><span>${x.l}</span></div>`).join('')}<div class="goal-line" style="bottom:calc(${goal / max * 100}% * .8 + 18px)"></div></div>
    <div class="section-title" style="margin-top:16px"><span>Objectif du jour</span></div>
    <div class="seg" id="goalSeg">${[10, 30, 50, 100].map(n => `<button data-goal="${n}" class="${n === goal ? 'active' : ''}">${n}</button>`).join('')}</div>
    <p class="muted small">Trie au moins ${goal} photos par jour pour faire grandir ta série 🔥.</p>`);
  $('#sheet').onclick = e => { const b = e.target.closest('[data-goal]'); if (!b) return; S.goal = +b.dataset.goal; saveSettings(); statsSheet(); renderHome(); };
}
function goalCheck() {
  const st = streakInfo(), goal = S.goal || 30;
  stats.goalHit = stats.goalHit || {};
  if (st.today >= goal && !stats.goalHit[dayKey()]) { stats.goalHit[dayKey()] = 1; saveStats(); try { confetti(); } catch (e) {} toast(`Objectif du jour atteint : ${goal} photos 🔥`, { ms: 3500 }); }
}

/* =========================================================
   Coffre privé (appli iPhone, Face ID)
   ========================================================= */
let vault = { open: false, items: [], sel: new Set() };
const vaultUrl = (id, s) => `tri://app/vault/thumb?id=${encodeURIComponent(id)}&s=${s}`;
async function renderVault() {
  const head = $('#vaultHead'), grid = $('#vaultGrid'), waiting = [...P.values()].filter(p => p.toVault);
  if (!NATIVE) { head.innerHTML = '<b>Le coffre existe dans l’appli iPhone</b><div class="muted small">Il range des photos à l’abri, derrière Face ID.</div>'; grid.innerHTML = ''; return; }
  if (!vault.open) {
    head.innerHTML = `<div class="vault-lock">${svg('<rect x="4" y="10" width="16" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>')}</div><b>Coffre privé</b>
      <div class="muted small" style="margin:4px 0 14px">Des photos rangées dans Tri, à l’abri des regards, derrière Face ID. Elles quittent l’appli Photos.</div>
      <button class="btn block" id="vaultOpen">Ouvrir avec Face ID</button>${waiting.length ? `<div class="muted small" style="margin-top:10px">${plural(waiting.length, 'photo prête', 'photos prêtes')} à y ranger.</div>` : ''}`;
    grid.innerHTML = '';
    $('#vaultOpen').onclick = async () => { try { const r = await native('vault.unlock'); vault.open = true; vault.items = r.items || []; renderVault(); } catch (e) { toast(e.message); } };
    return;
  }
  const n = vault.sel.size;
  head.innerHTML = `<div class="row nowrap"><b class="grow">${plural(vault.items.length, 'photo')} dans le coffre</b><button class="btn ghost sm" id="vaultLock">Fermer</button></div>
    ${waiting.length ? `<button class="btn block" id="vaultAdd" style="margin-top:10px">Ranger ${plural(waiting.length, 'photo prête', 'photos prêtes')}</button><div class="muted small" style="margin-top:6px">iOS demandera de confirmer leur retrait de Photos.</div>` : `<div class="muted small" style="margin-top:6px">Pour ajouter des photos : pendant le tri, touche « 🔒 Coffre ».</div>`}
    ${n ? `<div class="row" style="margin-top:10px"><button class="btn secondary grow" data-vact="restore">Remettre dans Photos (${n})</button><button class="btn secondary" data-vact="share">Partager</button><button class="btn danger" data-vact="remove">Supprimer</button></div>` : ''}`;
  grid.innerHTML = vault.items.length ? `<div class="grid">${vault.items.map(it => `<button class="tile ${vault.sel.has(it.id) ? 'sel' : ''}" data-vid="${esc(it.id)}"><img src="${vaultUrl(it.id, 360)}" alt="" loading="lazy">${it.k === 'v' ? '<span class="vbadge">▶</span>' : ''}</button>`).join('')}</div>`
    : `<div class="empty">${svg('<rect x="4" y="10" width="16" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>')}<div>Le coffre est vide</div></div>`;
  $('#vaultLock').onclick = () => { native('vault.lock').catch(() => {}); vault = { open: false, items: [], sel: new Set() }; renderVault(); };
  if ($('#vaultAdd')) $('#vaultAdd').onclick = async () => {
    try { const r = await native('vault.add', { ids: waiting.map(p => p.id.slice(3)) });
      if (!r.done) { toast('Rien n’a été rangé.'); return; }
      await removePhotos(waiting.map(p => p.id), true);
      vault.items = (await native('vault.list')).items || []; renderVault(); toast(`${plural(r.count, 'photo rangée', 'photos rangées')} dans le coffre 🔒`);
    } catch (e) { toast(e.message); }
  };
}
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-vid]'); if (t) { const id = t.dataset.vid; vault.sel.has(id) ? vault.sel.delete(id) : vault.sel.add(id); renderVault(); return; }
  const a = e.target.closest('[data-vact]'); if (!a) return;
  const ids = [...vault.sel];
  if (a.dataset.vact === 'share') { native('vault.share', { ids }).catch(er => toast(er.message)); return; }
  if (a.dataset.vact === 'restore') { try { const r = await native('vault.restore', { ids }); if (r.done) { vault.sel.clear(); vault.items = (await native('vault.list')).items || []; renderVault(); toast(`${plural(r.count, 'photo remise', 'photos remises')} dans Photos`); importNative({ quiet: true }); } } catch (er) { toast(er.message); } return; }
  if (a.dataset.vact === 'remove') confirmSheet(`Supprimer ${plural(ids.length, 'photo')} du coffre ?`, 'Elles seront effacées pour de bon (elles ne sont plus dans Photos).', 'Supprimer définitivement', async () => {
    try { await native('vault.remove', { ids }); vault.sel.clear(); vault.items = (await native('vault.list')).items || []; renderVault(); } catch (er) { toast(er.message); } });
});
document.addEventListener('click', e => {
  const no = e.target.closest('[data-taste-no]');
  if (no) { const k = no.dataset.tasteNo; tastes.no[k] = (tastes.no[k] || 0) + 1; if (tastes.no[k] >= 2) { tastes.snooze[k] = Date.now() + 30 * 864e5; tastes.no[k] = 0; toast('D’accord, plus de suggestion de ce genre pendant 30 jours'); } else tastes.snooze[k] = Date.now() + 864e5; saveTastes(); renderHome(); return; }
  const all = e.target.closest('[data-taste-all]');
  if (all) { const sg = suggestion(); if (!sg || sg.k !== all.dataset.tasteAll) return;
    confirmSheet(`Mettre ${plural(sg.list.length, 'photo')} à la corbeille ?`, 'Elles vont dans la corbeille de Tri (pas encore supprimées de Photos). Les favoris ne sont jamais touchés, et tu peux tout remettre depuis la corbeille.', 'Mettre à la corbeille', () => {
      decide(sg.list.map(p => p.id), ACT.trash, { label: 'Suggestion' }); undoToast(`${plural(sg.list.length, 'photo')} dans la corbeille`); renderHome(); }); }
});
// Page « Ce que Tri a appris »
function tastesSheet() {
  const rows = Object.entries(TASTE).map(([k, t]) => ({ k, t, h: habit(k) })).filter(r => r.h.n);
  openSheet(`<h3>Ce que Tri a appris</h3><p class="muted small" style="margin:0 0 10px">Tri compte tes choix (garder ou jeter) par type de photo, seulement sur ton téléphone. Il ne propose un tri rapide qu’après 20 décisions presque toutes dans le même sens, et ne supprime jamais rien sans toi.</p>
    <label class="opt" style="border:0"><span class="grow">Apprendre mes habitudes</span><span class="switch"><input type="checkbox" id="tasteOn" ${tastes.on ? 'checked' : ''}><span></span></span></label>
    <div class="card" style="padding:0 14px">${rows.length ? rows.map(r => `<div class="opt"><span class="grow">${cap(r.t.l)}<small>${r.h.trash >= 0.5 ? `jetées à ${Math.round(r.h.trash * 100)} %` : `gardées à ${Math.round((1 - r.h.trash) * 100)} %`} · ${plural(r.h.n, 'décision')}</small></span><button class="btn ghost sm" data-forget="${r.k}">Oublier</button></div>`).join('')
      : '<div class="opt muted">Rien d’appris pour l’instant : trie quelques photos.</div>'}</div>
    ${rows.length ? '<button class="btn danger block" id="tasteReset" style="margin-top:10px">Tout réinitialiser</button>' : ''}`);
  $('#tasteOn').addEventListener('change', e => { tastes.on = e.target.checked; saveTastes(); renderHome(); });
  $('#sheet').onclick = e => {
    const f = e.target.closest('[data-forget]'); if (f) { delete tastes.c[f.dataset.forget]; delete tastes.snooze[f.dataset.forget]; delete tastes.no[f.dataset.forget]; saveTastes(); tastesSheet(); renderHome(); return; }
    if (e.target.closest('#tasteReset')) { tastes.c = {}; tastes.no = {}; tastes.snooze = {}; saveTastes(); tastesSheet(); renderHome(); toast('Habitudes oubliées'); }
  };
}
window.addEventListener('tri-native', e => { if (e.detail.name === 'vaultLocked') { vault = { open: false, items: [], sel: new Set() }; if (currentView === 'vault') renderVault(); } });
document.addEventListener('click', e => {
  const sp = e.target.closest('[data-space]'); if (sp) { spaceSheet(sp.dataset.space); return; }
  if (e.target.closest('#goalBtn')) statsSheet();
});
document.addEventListener('click', e => {
  const s = e.target.closest('[data-swipe]'); if (s) { startSwipe(s.dataset.swipe); return; }
  const pl = e.target.closest('[data-pile]'); if (pl) { openPile(pl.dataset.pile); return; }
  const g = e.target.closest('[data-go]'); if (g) { show(g.dataset.go); return; }
  if (e.target.closest('[data-nimport]')) { importNative(); return; }
  const np = e.target.closest('[data-nplay]'); if (np) { const p = P.get(byN[+np.dataset.nplay]); if (p) native('photos.play', { id: p.id.slice(3) }).catch(er => toast(er.message)); return; }
  if (e.target.closest('[data-nsettings]')) { native('openSettings').catch(() => {}); return; }
  if (e.target.closest('[data-pick]')) { if (NATIVE) importNative(); else $('#fileInput').click(); }
  if (e.target.closest('[data-folder]')) $('#folderInput').click();
  if (e.target.closest('[data-pickvideo]')) $('#videoInput').click();
});
$('#btnContinue').addEventListener('click', () => {
  if (sw.built && sw.idx < sw.queue.length) show('swipe'); else startSwipe('todo');
});

/* =========================================================
   Vue pile (grille)
   ========================================================= */
let pileKey = 'all', pileFilter = 'all';
const LIB_FILTERS = [['all', 'Toutes'], ['todo', 'Non triées'], ['keep', 'Gardées'], ['fav', 'Favoris'], ['later', 'Plus tard'], ['trash', 'Jetées'], ['video', 'Vidéos']];
let query='';
const resetSearch=ExpandableSearch($('#pileSearch'),value=>{query=value;renderPile()});
function openPile(key) { query='';resetSearch();pileKey = key; pileFilter = 'all'; show('pile'); }
function pileList() {
  const def = pileDef(pileKey);
  let list = pileItems(def);
  if (def.lib && pileFilter !== 'all') {
    const f = { todo: p => !decided(p), keep: p => p.status === 'keep', fav: p => p.fav, later: p => p.status === 'later', trash: p => p.status === 'trash', video: p => p.kind === 'video' }[pileFilter];
    list = list.filter(f);
  }
  if(query)list=list.filter(p=>String(p.name||'').toLocaleLowerCase('fr').includes(query)||new Date(p.date).toLocaleDateString('fr-FR').includes(query));
  if (def.order === 'quality' || def.order === 'size') sortList(list, def.order);
  return { def, list };
}
function renderPileHeader() {
  const { def, list } = pileList();
  $('#title').textContent = def.label;
  const todo = list.filter(p => !decided(p)).length, tr = list.filter(p => p.status === 'trash');
  $('#pileSub').textContent = `${plural(list.length, 'élément')} · ${todo} à trier` + (tr.length ? ` · ${tr.length} jetée(s), ${fmtSize(tr.reduce((s, p) => s + p.size, 0))}` : '');
  const btns = [];
  const browse = browsePile(pileKey);
  btns.push(`<button class="btn sm" data-pact="swipe" ${(browse ? list.length : todo) ? '' : 'disabled'}>Trier au swipe</button>`);
  if (!browse && list.length > todo) btns.push(`<button class="btn secondary sm" data-pact="again">Retrier les ${list.length - todo} déjà triées</button>`);
  if (def.burst) btns.push(`<button class="btn danger sm" data-pact="burst" ${todo ? '' : 'disabled'}>Tout jeter (${todo})</button>`);
  if (def.album || def.key === 'fav' || def.key === 'kept') {
    btns.push(`<button class="btn secondary sm" data-pact="share">Enregistrer / partager</button>`);
    btns.push(`<button class="btn secondary sm" data-pact="zip">ZIP</button>`);
  }
  if (def.album) { btns.push(`<button class="btn ghost sm" data-pact="rename">Renommer</button>`); btns.push(`<button class="btn ghost sm" data-pact="delalbum" style="color:var(--danger)">Supprimer l'album</button>`); }
  $('#pileActions').innerHTML = btns.join('');
}
function renderPile() {
  const { def, list } = pileList();
  renderPileHeader();
  const chips = $('#pileChips');
  chips.classList.toggle('hidden', !def.lib);
  if (def.lib) chips.innerHTML = LIB_FILTERS.map(([k, l]) => `<button class="chipb ${k === pileFilter ? 'active' : ''}" data-pf="${k}">${l}</button>`).join('');
  const grid = $('#pileGrid'); grid.dataset.host = '1';
  if (!list.length) { grid.innerHTML = `<div class="empty">${IC.done}<div>Rien ici pour l’instant</div></div>`; grid._ids = []; return; }
  renderGrid(grid, list, def.lib || def.album || def.key === 'fav' || def.key === 'kept');
}
$('#pileChips').addEventListener('click', e => { const b = e.target.closest('[data-pf]'); if (!b) return; pileFilter = b.dataset.pf; renderPile(); });
$('#pileActions').addEventListener('click', e => {
  const b = e.target.closest('[data-pact]'); if (!b) return;
  const { def, list } = pileList();
  const a = b.dataset.pact;
  if (a === 'swipe') startSwipe(pileKey, null, false,list);
  if (a === 'again') startSwipe(pileKey, null, true,list);
  if (a === 'burst') {
    const ids = list.filter(p => !decided(p)).map(p => p.id);
    decide(ids, ACT.trash, { label: 'Tout jeter' });
    undoToast(`${plural(ids.length, 'photo')} dans la corbeille`);
  }
  if (a === 'share') sharePhotos(list.filter(p => p.status !== 'trash'));
  if (a === 'zip') exportZip(list.filter(p => p.status !== 'trash'), def.label.replace(/^\S+\s/, ''), false);
  if (a === 'rename' && def.album) albumSheet(def.album);
  if (a === 'delalbum' && def.album) confirmSheet(`Supprimer l'album « ${esc(def.album.name)} » ?`, 'Les photos ne sont pas supprimées, seulement l’album.', 'Supprimer l’album', () => deleteAlbum(def.album.id));
});

/* =========================================================
   Tri au swipe
   ========================================================= */
const sw = { key: 'todo', ord: null, queue: [], idx: 0, built: false, pushed: new Set(), startTrash: 0 };
// Une photo triée (gardée ou jetée) ne revient plus, sauf si on demande exprès à retrier.
// « Gardées », « Favoris » et les albums servent à revoir : on y voit tout.
const browsePile = key => key === 'kept' || key === 'fav' || key.startsWith('a:');
function startSwipe(key, ord, again = sw.key === key && sw.again, subset) {
  const def = pileDef(key);
  let list = subset || pileItems(def);
  if (!again && !browsePile(key)) list = list.filter(p => !decided(p));
  sortList(list, ord || def.order || 'date-desc');
  if (!def.review) { const later = list.filter(p => p.status === 'later'); list = list.filter(p => p.status !== 'later').concat(later); }
  Object.assign(sw, { key, again, ord: ord || null, queue: list.map(p => p.id), idx: 0, built: true, pushed: new Set() });
  if (currentView !== 'swipe') show('swipe'); else drawSwipe();
}
function enterSwipe() { if (!sw.built) { startSwipe('todo'); return; } drawSwipe(); renderAlbumBar(); }

const urlWin = new Map(), urlCtx = { swipe: [], viewer: [], compare: [] };
function origOf(id) { return files.get(id) || origs.get(id) || (NATIVE && isPh(id) ? { native: true } : null); }
function origUrl(id) {
  if (NATIVE && isPh(id)) { const p = P.get(id); return p && p.kind === 'video' ? null : phUrl('full', id, 2400); }
  if (urlWin.has(id)) return urlWin.get(id);
  const f = origOf(id); if (!f) return null;
  const u = URL.createObjectURL(f); urlWin.set(id, u); return u;
}
function useUrls(ctxName, ids) {
  urlCtx[ctxName] = ids;
  const keep = new Set(Object.values(urlCtx).flat());
  for (const [id, u] of urlWin) if (!keep.has(id)) { if (u.startsWith('blob:')) URL.revokeObjectURL(u); urlWin.delete(id); }
}

function chipsFor(p, withDate = true) {
  const c = [];
  if (withDate) c.push(`<span class="chip">${fmtDate(p.date)}</span>`);
  if (p.kind === 'video') c.push(`<span class="chip">▶ ${fmtDur(p.dur || 0)} · ${fmtSize(p.size)}</span>`);
  if (isBlur(p)) c.push('<span class="chip red">Floue</span>');
  if (isDark(p)) c.push('<span class="chip red">Sombre</span>');
  if (isBright(p)) c.push('<span class="chip red">Surexposée</span>');
  if (p.shot) c.push('<span class="chip">Capture</span>');
  if (p._exact) c.push('<span class="chip red">Doublon identique</span>');
  else if (p._grp >= 0) c.push(`<span class="chip ${p._best ? 'gold' : ''}">${p._best ? '★ Meilleure du groupe' : 'Similaire'}</span>`);
  if (p.fav) c.push('<span class="chip gold">★ Favori</span>');
  if (p.status === 'later') c.push('<span class="chip">Plus tard</span>');
  if (p.albums.length) c.push(`<span class="chip">${esc(p.albums.map(a => (albums.find(x => x.id === a) || {}).emoji || '').join(''))}</span>`);
  return c.join('');
}
function mediaHTML(p, id) {
  const u = origUrl(p.id);
  if (p.kind === 'video' && u) return `<video ${id ? `id="${id}"` : ''} src="${u}" muted autoplay loop playsinline></video>`;
  if (p.kind === 'video' && NATIVE && isPh(p.id) && id === 'vEl') return `<img id="vEl" src="${thumbs.get(p.id) || ''}" alt=""><button class="nplay" data-nplay="${p._n}" aria-label="Lire la vidéo"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg></button>`;
  return `<img ${id ? `id="${id}"` : ''} src="${thumbs.get(p.id) || ''}" alt="">`;
}
function upgradeImg(el, p) {
  if (!el || p.kind === 'video') return;
  const u = origUrl(p.id); if (!u) return;
  const im = new Image();
  im.onload = () => { if (el.isConnected) el.src = u; };
  im.src = u;
}
function drawSwipe() {
  const def = pileDef(sw.key);
  $('#swPile').textContent = def.label;
  const total = sw.queue.length, idx = Math.min(sw.idx, total);
  $('#swCount').textContent = total ? `${Math.min(idx + 1, total)} / ${total}` : '';
  $('#swProg').style.width = total ? (idx / total * 100) + '%' : '0';
  const wrap = $('#swipeWrap');
  while (sw.idx < total && !P.has(sw.queue[sw.idx])) sw.idx++;
  const p = P.get(sw.queue[sw.idx]);
  $('#swipeActions').style.visibility = p ? 'visible' : 'hidden';
  $('#albar').style.visibility = p ? 'visible' : 'hidden';
  if (!p) {
    useUrls('swipe', []);
    if (!P.size) { wrap.innerHTML = `<div class="empty" style="padding-top:18vh">${IC.done}<div>Importe des photos depuis l’Accueil pour commencer</div><button class="btn" style="margin-top:14px" data-pick>Choisir des photos</button></div>`; return; }
    const q = sw.queue.map(id => P.get(id)).filter(Boolean);
    const tr = q.filter(x => x.status === 'trash');
    const nextMonth = def.month ? nextMonthKey(def.month) : null;
    wrap.innerHTML = `<div class="empty" style="padding-top:12vh">${IC.done}<h3>${total ? 'Pile terminée !' : 'Rien à trier ici'}</h3>
      <div>${total ? `${plural(q.length, 'photo triée', 'photos triées')} · ${tr.length} jetée(s) · ${fmtSize(tr.reduce((s, x) => s + x.size, 0))} à libérer` : 'Choisis une autre pile en haut.'}</div>
      <div class="row" style="justify-content:center;margin-top:16px">${nextMonth ? `<button class="btn" data-swipe="m:${nextMonth}">${monthLabel(nextMonth)} →</button>` : ''}<button class="btn secondary" id="swChoose">Choisir une pile</button></div></div>`;
    $('#swChoose').addEventListener('click', pileSheet);
    if (total && !sw.celebrated) { sw.celebrated = true; confetti(); }
    return;
  }
  sw.celebrated = false;
  const next = P.get(sw.queue[sw.idx + 1]);
  wrap.innerHTML = (next ? `<div class="swipe-card behind"><div class="swbg" style="background-image:url('${thumbs.get(next.id) || ''}')"></div><img src="${thumbs.get(next.id) || ''}" alt=""></div>` : '') +
    `<div class="swipe-card" id="swCard"><div class="swbg" style="background-image:url('${thumbs.get(p.id) || ''}')"></div>${mediaHTML(p, 'swMedia')}
      <div class="stamp keep">GARDER</div><div class="stamp trash">JETER</div><div class="stamp fav">★ FAVORI</div><div class="stamp later">PLUS TARD</div>
      <div class="info">${chipsFor(p)}</div></div>`;
  upgradeImg($('#swMedia'), p);
  const win = sw.queue.slice(sw.idx, sw.idx + 3);
  useUrls('swipe', win);
  win.slice(1).forEach(id => { const q = P.get(id); if (q && q.kind === 'image') { const u = origUrl(id); if (u) { const im = new Image(); im.src = u; } } });
  bindSwipe($('#swCard'), p);
}
function nextMonthKey(k) {
  const ks = [...new Set(order.map(id => monthKey(P.get(id).date)))];
  const i = ks.indexOf(k);
  for (let j = i + 1; j < ks.length; j++) { if (order.some(id => monthKey(P.get(id).date) === ks[j] && !decided(P.get(id)))) return ks[j]; }
  for (let j = 0; j < i; j++) { if (order.some(id => monthKey(P.get(id).date) === ks[j] && !decided(P.get(id)))) return ks[j]; }
  return null;
}
function dirOf(dx, dy, W, H) {
  if (Math.abs(dx) >= Math.abs(dy)) { if (dx > W * 0.28) return 'keep'; if (dx < -W * 0.28) return 'trash'; }
  else { if (dy < -H * 0.16) return 'fav'; if (dy > H * 0.16) return 'later'; }
  return null;
}
function bindSwipe(card, p) {
  const tilt=VelocityTilt(card);
  let sx = 0, sy = 0, dx = 0, dy = 0, drag = false, crossed = null;
  const st = k => card.querySelector('.stamp.' + k);
  card.addEventListener('pointerdown', e => { drag = true; sx = e.clientX; sy = e.clientY; dx = dy = 0; card.setPointerCapture(e.pointerId); card.style.transition = 'none'; });
  card.addEventListener('pointermove', e => {
    if (!drag) return;
    dx = e.clientX - sx; dy = e.clientY - sy;
    card.style.transform = `translate(${dx}px,${dy}px)`;tilt.move(dx,e.timeStamp);
    const W = card.offsetWidth, H = card.offsetHeight;
    const horiz = Math.abs(dx) >= Math.abs(dy);
    st('keep').style.opacity = horiz ? clamp(dx / (W * .28), 0, 1) : 0;
    st('trash').style.opacity = horiz ? clamp(-dx / (W * .28), 0, 1) : 0;
    st('fav').style.opacity = !horiz ? clamp(-dy / (H * .16), 0, 1) : 0;
    st('later').style.opacity = !horiz ? clamp(dy / (H * .16), 0, 1) : 0;
    const d = dirOf(dx, dy, W, H);
    if (d && d !== crossed) vibrate(12);
    crossed = d;
  });
  const end = e => {
    if (!drag) return; drag = false;tilt.reset();
    if(e.type==='pointercancel'){card.style.transform='';card.querySelectorAll('.stamp').forEach(el=>el.style.opacity=0);return}
    card.style.transition = 'transform .22s ease';
    const d = dirOf(dx, dy, card.offsetWidth, card.offsetHeight);
    if (d) swipeAct(d);
    else {
      card.style.transform = ''; card.querySelectorAll('.stamp').forEach(s => s.style.opacity = 0);
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) openViewer(sw.queue, sw.idx, drawSwipe);
    }
  };
  card.addEventListener('pointerup', end); card.addEventListener('pointercancel', end);
}
function swipeAct(dir, albumId) {
  const id = sw.queue[sw.idx], p = P.get(id); if (!p) return;
  const card = $('#swCard');
  if (card) {
    const t = { keep: 'translate(130%,0) rotate(18deg)', trash: 'translate(-130%,0) rotate(-18deg)', fav: 'translate(0,-130%)', later: 'translate(0,130%)' }[dir];
    card.style.transition = 'transform .22s ease, opacity .22s'; card.style.transform = t; card.style.opacity = 0;
  }
  const fn = albumId ? (q => { if (!q.albums.includes(albumId)) q.albums.push(albumId); q.status = 'keep'; }) : ACT[dir];
  const entry = decide(id, fn, { count: true });
  entry.swipe = { idx: sw.idx, pushed: false };
  if (dir === 'later' && !pileDef(sw.key).review && !sw.pushed.has(id)) { sw.queue.push(id); sw.pushed.add(id); entry.swipe.pushed = true; }
  sw.idx++;
  setTimeout(drawSwipe, 170);
}
function swipeUndo() {
  const u = undo();
  if (!u) { toast('Rien à annuler'); return; }
  if (u.swipe) {
    if (u.swipe.pushed) { const id = sw.queue.pop(); sw.pushed.delete(id); }
    sw.idx = u.swipe.idx;
  }
  drawSwipe();
}
$('#swKeep').addEventListener('click', () => swipeAct('keep'));
$('#swTrash').addEventListener('click', () => swipeAct('trash'));
$('#swFav').addEventListener('click', () => swipeAct('fav'));
$('#swLater').addEventListener('click', () => swipeAct('later'));
$('#swUndo').addEventListener('click', swipeUndo);
$('#swPileBtn').addEventListener('click', pileSheet);
$('#swOrderBtn').addEventListener('click', () => {
  const def = pileDef(sw.key), cur = sw.ord || def.order || 'date-desc';
  openSheet(`<h3>Ordre de tri</h3><div class="card" style="padding:0 14px">${ORDERS.map(([k, l]) => `<button class="opt ${k === cur ? 'active' : ''}" data-ord="${k}"><span class="grow">${l}</span>${k === cur ? IC.check.replace('<svg', '<svg width="20" height="20"') : ''}</button>`).join('')}</div>`);
  $('#sheet').onclick = e => { const b = e.target.closest('[data-ord]'); if (!b) return; closeSheet(); startSwipe(sw.key, b.dataset.ord); };
});
function renderAlbumBar() {
  $('#albar').innerHTML = (NATIVE ? `<button data-tovault>🔒 Coffre</button>` : '') + albums.map(a => `<button data-alb="${a.id}">${a.emoji} ${esc(a.name)}</button>`).join('') + `<button class="add" data-newalb>＋ Album</button>`;
}
$('#albar').addEventListener('click', e => {
  if (e.target.closest('[data-tovault]')) { swipeAct('keep'); const id = sw.queue[sw.idx - 1], q = P.get(id); if (q) { q.toVault = true; markDirty(id); } toast('Mise de côté pour le coffre', { action: 'Ouvrir', fn: () => show('vault') }); return; }
  const b = e.target.closest('[data-alb]');
  if (b) { const a = albums.find(x => x.id === b.dataset.alb); swipeAct('keep', a.id); toast(`Ajoutée à ${a.emoji} ${a.name}`); return; }
  if (e.target.closest('[data-newalb]')) albumSheet(null, a => { renderAlbumBar(); swipeAct('keep', a.id); toast(`Ajoutée à ${a.emoji} ${a.name}`); });
});
function pileSheet() {
  const all = [...P.values()];
  const todoOf = f => all.filter(p => f(p) && !decided(p)).length;
  const months = [...new Set(order.map(id => monthKey(P.get(id).date)))];
  const opt = (key, label, n) => `<button class="opt ${sw.key === key ? 'active' : ''}" data-sk="${key}"><span class="grow">${label}</span><span class="muted">${n}</span></button>`;
  openSheet(`<h3>Que veux-tu trier ?</h3>
    <div class="card" style="padding:0 14px">${opt('todo', 'Toutes les non triées', todoOf(() => true))}${opt('later', 'Plus tard', all.filter(BASE.later.filter).length)}${opt('fav', 'Favoris', all.filter(p => p.fav).length)}${opt('all', 'Toutes les photos (revoir)', all.length)}</div>
    <div class="section-title"><span>Par mois</span></div>
    <div class="card" style="padding:0 14px">${months.map(k => opt('m:' + k, monthLabel(k), todoOf(p => monthKey(p.date) === k))).join('') || '<div class="muted small" style="padding:12px 0">Aucune photo</div>'}</div>
    <div class="section-title"><span>Nettoyage</span></div>
    <div class="card" style="padding:0 14px">${['exact', 'blur', 'dark', 'bright', 'shot', 'videos'].map(k => opt(k, BASE[k].label, todoOf(BASE[k].filter))).join('')}</div>
    ${albums.length ? `<div class="section-title"><span>Albums</span></div><div class="card" style="padding:0 14px">${albums.map(a => opt('a:' + a.id, `${a.emoji} ${esc(a.name)}`, all.filter(p => p.albums.includes(a.id)).length)).join('')}</div>` : ''}`);
  $('#sheet').onclick = e => { const b = e.target.closest('[data-sk]'); if (!b) return; closeSheet(); startSwipe(b.dataset.sk); };
}

/* =========================================================
   Doublons
   ========================================================= */
function renderDupSummary() {
  const open = groups.filter(g => !groupResolved(g));
  $('#dupSummary').textContent = groups.length ? `${open.length}/${groups.length} groupe(s) à trier` : '';
  $('#btnDupAll').disabled = !open.length;
  $('#btnDupAll').textContent = open.length ? `Garder les ★, jeter le reste (${groupExtra()})` : 'Tous les groupes sont triés';
}
function renderDups() {
  if(grouping){$('#dupList').textContent='Recherche des photos similaires…';return}
  renderDupSummary();
  const showDone = $('#dupShowDone').checked;
  const list = groups.map((g, gi) => ({ g, gi })).filter(x => showDone || !groupResolved(x.g));
  if (!list.length) {
    $('#dupList').innerHTML = `<div class="empty">${IC.done}<div>${P.size ? (groups.length ? 'Tous les groupes sont triés 🎉' : 'Aucun doublon trouvé') : 'Importe des photos depuis l’Accueil'}</div></div>`;
    return;
  }
  const CH = 40; let i = 0;
  const host = $('#dupList'); host.innerHTML = '';
  const more = () => {
    let html = '';
    for (const end = Math.min(list.length, i + CH); i < end; i++) {
      const { g, gi } = list[i], p0 = P.get(g.ids[0]), d = new Date(p0.date);
      html += `<div class="group ${groupResolved(g) ? 'resolved' : ''}" data-host><div class="group-head"><div class="t">${plural(g.ids.length, 'photo')} · ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}${g.exact ? '<span class="pill">Identiques</span>' : ''}</div>
        <button class="btn secondary sm" data-cmp="${gi}">Comparer</button></div>
        <div class="strip">${g.ids.map((id, k) => tileHTML(P.get(id), k === 0 ? '<span class="tag best">★ Meilleure</span>' : `<button class="mkbest" data-mkbest="${esc(id)}" aria-label="En faire la meilleure">★ Choisir</button>`)).join('')}</div>
        ${bestReason(g) ? `<div class="best-why">★ Meilleure : ${bestReason(g)}${P.get(g.ids[0]).userBest ? '' : ' · touche « Choisir » pour en prendre une autre'}</div>` : ''}
        <div class="group-acts"><button class="btn sm" data-grp="${gi}">Garder la meilleure</button>${g.ids.length > 5 ? `<button class="btn secondary sm" data-grp2="${gi}">Garder les 2 meilleures</button>` : ''}</div></div>`;
    }
    const s = host.querySelector('.sentinel'); if (s) s.remove();
    host.insertAdjacentHTML('beforeend', html);
    host.querySelectorAll('.group[data-host]').forEach(el => { if (!el._ids) { const gi = +el.querySelector('[data-grp]').dataset.grp; el._ids = groups[gi].ids; } });
    if (i < list.length) { host.insertAdjacentHTML('beforeend', '<div class="sentinel"></div>'); io.observe(host.lastElementChild); }
  };
  const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) more(); }, { rootMargin: '600px' });
  more();
}
function resolveGroups(gs, label, n = 1) {
  const best = new Set(gs.flatMap(g => g.ids.slice(0, n)));
  const ids = gs.flatMap(g => g.ids);
  decide(ids, p => { if (best.has(p.id)) p.status = 'keep'; else if (!p.fav) p.status = 'trash'; }, { label });
}
$('#dupList').addEventListener('click', e => {
  const b = e.target.closest('[data-grp]');
  // les photos en favori ne partent jamais à la corbeille automatiquement
  if (b) { const g = groups[+b.dataset.grp], n = g.ids.slice(1).filter(id => !P.get(id).fav).length; resolveGroups([g], 'Groupe'); b.closest('.group').classList.add('resolved'); undoToast(`${plural(n, 'photo')} dans la corbeille`); return; }
  const b2 = e.target.closest('[data-grp2]');
  if (b2) { const g = groups[+b2.dataset.grp2], n = g.ids.slice(2).filter(id => !P.get(id).fav).length; resolveGroups([g], 'Groupe', 2); b2.closest('.group').classList.add('resolved'); undoToast(`${plural(n, 'photo')} dans la corbeille`); return; }
  const mk = e.target.closest('[data-mkbest]');
  if (mk) { e.stopPropagation(); const p = P.get(mk.dataset.mkbest), g = groups[p._grp];
    for (const id of g.ids) { const q = P.get(id); if (q.userBest) { q.userBest = false; markDirty(id); } }
    p.userBest = true; markDirty(p.id); reorderGroups(); toast('Choisie comme meilleure du groupe'); return; }
  const c = e.target.closest('[data-cmp]'); if (c) openCompare(+c.dataset.cmp);
});
$('#btnDupAll').addEventListener('click', () => {
  const open = groups.filter(g => !groupResolved(g));
  const n = groupExtra();
  resolveGroups(open, 'Tous les groupes');
  renderDups();
  undoToast(`${plural(n, 'photo')} dans la corbeille`);
});
$('#dupShowDone').addEventListener('change', renderDups);

/* =========================================================
   Comparaison
   ========================================================= */
const cmp = { ids: [], a: 0, b: 1 };
function openCompare(gi) {
  cmp.ids = groups[gi].ids.slice(); cmp.a = 0; cmp.b = 1;
  $('#compare').classList.remove('hidden'); document.body.style.overflow = 'hidden';
  drawCompare();
}
function closeCompare() { $('#compare').classList.add('hidden'); document.body.style.overflow = ''; useUrls('compare', []); refreshView(); }
function drawCompare() {
  const A = P.get(cmp.ids[cmp.a]), B = P.get(cmp.ids[cmp.b]);
  $('#cTitle').textContent = `Comparer · ${plural(cmp.ids.length, 'photo')}`;
  const pane = (p, which) => `<div class="cpane ${p._best ? 'best' : ''}"><div class="cimg" data-copen="${which}"><img data-cimg="${which}" src="${thumbs.get(p.id)}" alt=""></div>
    <div class="cbar"><div class="grow"><span class="chip">Qualité ${p.q}</span><span class="chip">${p.w}×${p.h}</span><span class="chip">${fmtSize(p.size)}</span>${p._best ? '<span class="chip gold">★</span>' : ''}</div>
    <button class="cbtn trash ${p.status === 'trash' ? 'on' : ''}" data-cact="trash" data-w="${which}">Jeter</button><button class="cbtn keep ${p.status === 'keep' ? 'on' : ''}" data-cact="keep" data-w="${which}">Garder</button></div></div>`;
  $('#cPanes').innerHTML = pane(A, 'a') + pane(B, 'b');
  useUrls('compare', [A.id, B.id]);
  $$('[data-cimg]').forEach(el => upgradeImg(el, el.dataset.cimg === 'a' ? A : B));
  $('#cStrip').innerHTML = cmp.ids.map((id, i) => `<img src="${thumbs.get(id)}" data-ci="${i}" class="${i === cmp.a ? 'a' : i === cmp.b ? 'b' : ''} ${P.get(id).status === 'trash' ? 'trash' : ''}" alt="">`).join('');
  const land = matchMedia('(orientation:landscape),(min-width:900px)').matches;
  $('#cKeepA').textContent = `Garder la photo ${land ? 'de gauche' : 'du haut'}, jeter les ${cmp.ids.length - 1} autres`;
}
$('#cPanes').addEventListener('click', e => {
  const b = e.target.closest('[data-cact]');
  if (b) { const id = cmp.ids[b.dataset.w === 'a' ? cmp.a : cmp.b], p = P.get(id); const act = b.dataset.cact; decide(id, p.status === act ? ACT.reset : ACT[act]); drawCompare(); return; }
  const o = e.target.closest('[data-copen]'); if (o) openViewer(cmp.ids, o.dataset.copen === 'a' ? cmp.a : cmp.b, drawCompare);
});
$('#cStrip').addEventListener('click', e => {
  const t = e.target.closest('[data-ci]'); if (!t) return;
  const i = +t.dataset.ci; if (i === cmp.a) return;
  cmp.b = i; drawCompare();
});
$('#cSwap').addEventListener('click', () => { [cmp.a, cmp.b] = [cmp.b, cmp.a]; drawCompare(); });
$('#cClose').addEventListener('click', closeCompare);
$('#cKeepA').addEventListener('click', () => {
  const keep = cmp.ids[cmp.a];
  decide(cmp.ids, p => { p.status = p.id === keep ? 'keep' : (p.fav ? p.status : 'trash'); });
  closeCompare(); undoToast(`${cmp.ids.length - 1} photo(s) dans la corbeille`);
});

/* =========================================================
   Albums
   ========================================================= */
const EMOJIS = ['📁','✈️','🏖️','🎉','❤️','👨‍👩‍👧','🐶','🍕','🎓','⚽','🎵','🌄','📸','🛍️','🎮','📄'];
function renderAlbums() {
  const all = [...P.values()];
  const cover = f => { const id = order.find(i => f(P.get(i)) && P.get(i).status !== 'trash'); return id ? `<img src="${thumbs.get(id)}" alt="" loading="lazy">` : ''; };
  const favN = all.filter(p => p.fav).length;
  $('#albumGrid').innerHTML =
    `<button class="acard" data-pile="fav"><div class="acov">${cover(p => p.fav) || '⭐'}</div><div class="an">⭐ Favoris</div><div class="ac">${plural(favN, 'photo')}</div></button>` +
    albums.map(a => { const n = all.filter(p => p.albums.includes(a.id)).length; return `<button class="acard" data-pile="a:${a.id}"><div class="acov">${cover(p => p.albums.includes(a.id)) || a.emoji}</div><div class="an">${a.emoji} ${esc(a.name)}</div><div class="ac">${plural(n, 'photo')}</div></button>`; }).join('') +
    `<button class="acard new" id="btnNewAlbum"><div class="acov">＋</div><div class="an">Nouvel album</div><div class="ac">Classe pendant le tri</div></button>`;
  $('#btnNewAlbum').addEventListener('click', () => albumSheet(null, () => renderAlbums()));
}
function albumSheet(album, onDone) {
  let emoji = album ? album.emoji : EMOJIS[0];
  openSheet(`<h3>${album ? 'Renommer l’album' : 'Nouvel album'}</h3>
    <input class="text-in" id="albName" placeholder="Nom de l’album" maxlength="40" value="${album ? esc(album.name) : ''}">
    <div class="emojis">${EMOJIS.map(e => `<button data-em="${e}" class="${e === emoji ? 'active' : ''}">${e}</button>`).join('')}</div>
    <button class="btn block" id="albOk">${album ? 'Enregistrer' : 'Créer l’album'}</button>`);
  setTimeout(() => { try { $('#albName').focus(); } catch (e) {} }, 250);
  $('#sheet').onclick = e => {
    const em = e.target.closest('[data-em]');
    if (em) { emoji = em.dataset.em; $$('#sheet [data-em]').forEach(b => b.classList.toggle('active', b === em)); }
  };
  const ok = () => {
    const name = $('#albName').value.trim() || 'Album';
    let a = album;
    if (a) { a.name = name; a.emoji = emoji; }
    else { a = { id: 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name, emoji, created: Date.now() }; albums.push(a); }
    DB.put('albums', a).catch(() => {});
    closeSheet(); renderAlbumBar();
    if (onDone) onDone(a); else refreshView();
  };
  $('#albOk').addEventListener('click', ok);
  $('#albName').addEventListener('keydown', e => { if (e.key === 'Enter') ok(); });
}
function deleteAlbum(aid) {
  albums = albums.filter(a => a.id !== aid);
  DB.del('albums', aid).catch(() => {});
  for (const p of P.values()) if (p.albums.includes(aid)) { p.albums = p.albums.filter(x => x !== aid); markDirty(p.id); }
  renderAlbumBar(); show('albums'); toast('Album supprimé');
}

/* =========================================================
   Corbeille, suppression guidée
   ========================================================= */
const trashList = () => [...P.values()].filter(p => p.status === 'trash').sort((a, b) => a.date - b.date);
function renderTrash() {
  const list = trashList(), size = list.reduce((s, p) => s + p.size, 0);
  $('#trashCount').textContent = plural(list.length, 'photo');
  $('#trashSize').textContent = list.length ? `≈ ${fmtSize(size)} à libérer dans ta galerie` : (NATIVE ? 'Les photos que tu jettes arrivent ici. Rien n’est supprimé de Photos tant que tu n’as pas touché « Supprimer de Photos ».' : 'Les photos que tu jettes arrivent ici. Rien n’est supprimé tant que tu ne l’as pas fait dans Photos.');
  ['#btnGuided', '#btnCopy', '#btnCsv', '#btnRestoreAll'].forEach(s => $(s).disabled = !list.length);
  $('#btnEmptyApp').classList.toggle('hidden', !list.length || (NATIVE && list.every(p => isPh(p.id))));
  const grid = $('#trashGrid'); grid.dataset.host = '1';
  if (!list.length) { grid.innerHTML = ''; grid._ids = []; return; }
  renderGrid(grid, list, false);
}
$('#btnRestoreAll').addEventListener('click', () => { const ids = trashList().map(p => p.id); decide(ids, ACT.reset); renderTrash(); undoToast(`${plural(ids.length, 'photo restaurée', 'photos restaurées')}`); });
$('#btnCopy').addEventListener('click', async () => {
  const txt = trashList().map(p => `${fmtDate(p.date)} — ${p.name}`).join('\n');
  try { await navigator.clipboard.writeText(txt); toast('Liste copiée'); }
  catch (e) { openSheet(`<h3>Liste</h3><textarea class="text-in" style="height:50vh;padding:10px;font:13px ui-monospace,monospace">${esc(txt)}</textarea>`); }
});
$('#btnCsv').addEventListener('click', () => {
  const rows = [['date', 'heure', 'nom', 'taille_octets', 'type']].concat(trashList().map(p => { const d = new Date(p.date); return [dayKey(p.date), fmtTime(p.date), p.name, p.size, p.kind]; }));
  const csv = '﻿' + rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\n');
  offerFile(new Blob([csv], { type: 'text/csv' }), `liste-suppression-${dayKey()}.csv`);
});
$('#btnHowDelete').addEventListener('click', () => openSheet(`<h3>Pourquoi je dois supprimer moi-même ?</h3><div class="help">
  <p>Pour des raisons de sécurité, <b>aucun site web</b> (même installé sur l'écran d'accueil) n'a le droit de supprimer des photos de ta galerie. L'appli prépare la liste, tu supprimes dans <b>Photos</b>.</p>
  <ol><li>Ouvre la <b>Suppression guidée</b> : les photos sont regroupées par jour.</li>
  <li>Dans Photos, tape la date dans la recherche (ex. « 3 novembre 2025 »), touche <b>Sélectionner</b>, coche les photos, puis la corbeille.</li>
  <li>Coche-les dans l'appli au fur et à mesure, puis retire-les de l'appli.</li></ol>
  <p>Les photos supprimées restent 30 jours dans <b>Supprimés récemment</b>. L'album <b>Doublons</b> de l'iPhone (Photos › Utilitaires) fusionne aussi les copies exactes en un geste.</p></div>
  <button class="btn block" style="margin-top:10px" data-close>Compris</button>`));
$('#btnGuided').addEventListener('click', () => show('guided'));
function renderGuided() {
  const list = trashList(), done = list.filter(p => p.done).length;
  $('#gProg').textContent = `${done} / ${list.length} supprimée(s) dans Photos`;
  $('#gBar').style.width = list.length ? (done / list.length * 100) + '%' : 0;
  $('#btnGuidedPurge').disabled = !done;
  $('#btnGuidedPurge').textContent = done ? `Retirer de l’appli les ${plural(done, 'photo cochée', 'photos cochées')}` : 'Coche les photos supprimées';
  let html = '', cur = '';
  for (const p of list) {
    const dk = dayKey(p.date);
    if (dk !== cur) { cur = dk; const n = list.filter(x => dayKey(x.date) === dk).length; html += `<div class="day">${fmtDay(p.date)} · ${n}</div>`; }
    html += `<div class="list-item ${p.done ? 'done' : ''}" data-gid="${p._n}"><img src="${thumbs.get(p.id) || ''}" alt="" loading="lazy"><div class="meta"><div><b>${fmtTime(p.date)}</b>${p.dateExif ? '' : ' <span class="muted small">(date approx.)</span>'}</div><div class="muted small">${esc(p.name)} · ${fmtSize(p.size)}</div></div><button class="check" aria-label="Fait">${IC.check}</button></div>`;
  }
  $('#gList').innerHTML = html || `<div class="empty">${IC.done}<div>La corbeille est vide</div></div>`;
}
$('#gList').addEventListener('click', e => {
  const it = e.target.closest('[data-gid]'); if (!it) return;
  const p = P.get(byN[+it.dataset.gid]); p.done = !p.done; markDirty(p.id);
  it.classList.toggle('done', p.done);
  const list = trashList(), done = list.filter(x => x.done).length;
  $('#gProg').textContent = `${done} / ${list.length} supprimée(s) dans Photos`;
  $('#gBar').style.width = (done / list.length * 100) + '%';
  $('#btnGuidedPurge').disabled = !done;
  $('#btnGuidedPurge').textContent = done ? `Retirer de l’appli les ${plural(done, 'photo cochée', 'photos cochées')}` : 'Coche les photos supprimées';
});
$('#btnGuidedPurge').addEventListener('click', () => {
  const ids = trashList().filter(p => p.done).map(p => p.id);
  confirmSheet(`Retirer ${plural(ids.length, 'photo')} de l’appli ?`, 'À faire seulement si tu les as bien supprimées dans Photos. L’appli les oubliera.', 'Retirer', async () => { await removePhotos(ids); show('trash'); });
});
$('#btnEmptyApp').addEventListener('click', () => {
  const ids = trashList().map(p => p.id);
  confirmSheet(`Retirer les ${plural(ids.length, 'photo')} de l’appli ?`, 'Ça ne supprime rien de ta galerie : fais-le d’abord dans Photos (suppression guidée). L’appli les oubliera.', 'Retirer de l’appli', async () => { await removePhotos(ids); renderTrash(); });
});
async function removePhotos(ids, quiet, deferRebuild=false) {
  ids.forEach(id => { const u = thumbs.get(id); if (u) URL.revokeObjectURL(u); thumbs.delete(id); files.delete(id); origs.delete(id); P.delete(id); dirty.delete(id); });
  try { await DB.del('photos', ids); await DB.del('blobs', ids); } catch (e) {}
  undoStack.length = 0;
  if(!deferRebuild){rebuild();updateBadges()} sw.built=false;
  if (!quiet) toast(`${plural(ids.length, 'photo retirée', 'photos retirées')} de l’appli`);
}

/* =========================================================
   Visionneuse (zoom)
   ========================================================= */
const vw = { ids: [], idx: 0, onClose: null, z: { s: 1, x: 0, y: 0 }, info: false };
function openViewer(ids, idx, onClose) {
  vw.ids = ids.filter(id => P.has(id)); vw.idx = clamp(vw.ids.indexOf(ids[idx]), 0, vw.ids.length - 1); vw.onClose = onClose || null;
  if (!vw.ids.length) return;
  $('#viewer').classList.remove('hidden'); document.body.style.overflow = 'hidden';
  drawViewer();
}
function closeViewer() {
  $('#viewer').classList.add('hidden'); if ($('#compare').classList.contains('hidden')) document.body.style.overflow = '';
  $('#vMedia').innerHTML = ''; useUrls('viewer', []);
  const cb = vw.onClose; vw.onClose = null; if (cb) cb();
}
function applyZ() { const m = $('#vMedia').firstElementChild; if (m) m.style.transform = `translate(${vw.z.x}px,${vw.z.y}px) scale(${vw.z.s})`; }
function drawViewer() {
  const p = P.get(vw.ids[vw.idx]); if (!p) { closeViewer(); return; }
  vw.z = { s: 1, x: 0, y: 0 };
  $('#vMedia').innerHTML = mediaHTML(p, 'vEl');
  const v = $('#vEl'); if (v.tagName === 'VIDEO') { v.controls = true; v.muted = false; }
  upgradeImg(v, p);
  useUrls('viewer', [p.id]);
  $('#vTitle').textContent = `${vw.idx + 1} / ${vw.ids.length}`;
  const info = [fmtDate(p.date) + (p.dateExif ? '' : ' (approx.)'), `${p.w}×${p.h}`, fmtSize(p.size)];
  if (vw.info) { if (isImg(p)) info.push(`Qualité ${p.q}/100`, `Netteté ${Math.round(p.sharp)}`, `Luminosité ${Math.round(p.lum)}`); if (p.make) info.push(p.make); info.push(p.name); if (!origOf(p.id)) info.push('Aperçu (original non chargé)'); }
  $('#vInfo').innerHTML = info.map(t => `<span class="chip">${esc(String(t))}</span>`).join('') + chipsFor(p, false);
  $$('#viewer [data-va]').forEach(b => { const a = b.dataset.va; b.classList.toggle('on', a === 'fav' ? p.fav : p.status === a); });
}
function vStep(d) { const n = vw.idx + d; if (n < 0 || n >= vw.ids.length) return; vw.idx = n; drawViewer(); }
$('#viewer').addEventListener('click', e => {
  const b = e.target.closest('[data-va]'); if (!b) return;
  const p = P.get(vw.ids[vw.idx]), a = b.dataset.va;
  if (a === 'fav') decide(p.id, p.fav ? ACT.unfav : ACT.fav);
  else decide(p.id, p.status === a ? ACT.reset : ACT[a]);
  drawViewer();
  if ((a === 'fav' ? p.fav : p.status === a) && vw.idx < vw.ids.length - 1) setTimeout(() => vStep(1), 200);
});
$('#vClose').addEventListener('click', closeViewer);
$('#vPrev').addEventListener('click', e => { e.stopPropagation(); vStep(-1); });
$('#vNext').addEventListener('click', e => { e.stopPropagation(); vStep(1); });
$('#vInfoBtn').addEventListener('click', () => { vw.info = !vw.info; drawViewer(); });
(() => {
  const st = $('#vStage');
  let t0 = null, pinch = null, lastTap = 0, moved = false;
  const zoomAt = (cx, cy, s) => { const r = st.getBoundingClientRect(); vw.z.s = s; vw.z.x = -(cx - r.left - r.width / 2) * (s - 1); vw.z.y = -(cy - r.top - r.height / 2) * (s - 1); if (s === 1) vw.z.x = vw.z.y = 0; applyZ(); };
  st.addEventListener('touchstart', e => {
    if (e.target.closest('button')) return;
    if (e.touches.length === 2) {
      const [a, b] = e.touches; pinch = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), s: vw.z.s }; t0 = null;
    } else if (e.touches.length === 1) {
      t0 = { x: e.touches[0].clientX, y: e.touches[0].clientY, zx: vw.z.x, zy: vw.z.y }; moved = false;
    }
  }, { passive: true });
  st.addEventListener('touchmove', e => {
    if (pinch && e.touches.length === 2) {
      e.preventDefault();
      const [a, b] = e.touches; vw.z.s = clamp(pinch.s * Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / pinch.d, 1, 6);
      if (vw.z.s === 1) vw.z.x = vw.z.y = 0; applyZ();
    } else if (t0 && e.touches.length === 1) {
      const dx = e.touches[0].clientX - t0.x, dy = e.touches[0].clientY - t0.y;
      if (Math.abs(dx) > 8 || Math.abs(dy) > 8) moved = true;
      if (vw.z.s > 1) { e.preventDefault(); vw.z.x = t0.zx + dx; vw.z.y = t0.zy + dy; applyZ(); }
    }
  }, { passive: false });
  st.addEventListener('touchend', e => {
    if (pinch) { if (e.touches.length < 2) pinch = null; return; }
    if (!t0) return;
    const tch = e.changedTouches[0], dx = tch.clientX - t0.x, dy = tch.clientY - t0.y;
    if (!moved) {
      const now = Date.now();
      if (now - lastTap < 300) { zoomAt(tch.clientX, tch.clientY, vw.z.s > 1 ? 1 : 2.5); lastTap = 0; }
      else lastTap = now;
    } else if (vw.z.s === 1) {
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) vStep(dx < 0 ? 1 : -1);
      else if (dy > 110 && Math.abs(dy) > Math.abs(dx)) closeViewer();
    }
    t0 = null;
  });
  st.addEventListener('dblclick', e => { if (!e.target.closest('button')) zoomAt(e.clientX, e.clientY, vw.z.s > 1 ? 1 : 2.5); });
  st.addEventListener('wheel', e => { if (!isFine()) return; e.preventDefault(); const s = clamp(vw.z.s * (e.deltaY < 0 ? 1.15 : 0.87), 1, 6); zoomAt(e.clientX, e.clientY, s); }, { passive: false });
})();

/* =========================================================
   Clavier (ordinateur)
   ========================================================= */
document.addEventListener('keydown', e => {
  if (e.target.matches('input,textarea')) return;
  if (!$('#viewer').classList.contains('hidden')) {
    const map = { ArrowRight: () => vStep(1), ArrowLeft: () => vStep(-1), Escape: closeViewer, x: () => $('[data-va="trash"]').click(), Backspace: () => $('[data-va="trash"]').click(), k: () => $('[data-va="keep"]').click(), f: () => $('[data-va="fav"]').click() };
    if (map[e.key]) { e.preventDefault(); map[e.key](); }
  } else if (!$('#compare').classList.contains('hidden')) { if (e.key === 'Escape') closeCompare(); }
  else if (!$('#sheetBg').classList.contains('hidden')) { if (e.key === 'Escape') closeSheet(); }
  else if (currentView === 'swipe' && sw.queue[sw.idx]) {
    const map = { ArrowRight: 'keep', ArrowLeft: 'trash', ArrowUp: 'fav', ArrowDown: 'later' };
    if (map[e.key]) { e.preventDefault(); swipeAct(map[e.key]); }
    else if (e.key === 'z' || e.key === 'Backspace') { e.preventDefault(); swipeUndo(); }
    else if (e.key === ' ') { e.preventDefault(); openViewer(sw.queue, sw.idx, drawSwipe); }
  }
});

/* =========================================================
   Feuilles
   ========================================================= */
/* Tri Motion — positions en px, durées en ms. Un ressort ne tourne que pendant son déplacement. */
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
function spring(write, stiffness=420, damping=32) {
  let value=0, target=0, speed=0, frame=0, last=0;
  function tick(now) {
    frame=0;
    let dt=Math.min(.04,(now-last)/1000); last=now;
    while(dt>0){
      const h=Math.min(dt,1/120);
      speed+=((target-value)*stiffness-speed*damping)*h;
      value+=speed*h; dt-=h;
    }
    if(reduceMotion.matches || document.hidden || (Math.abs(value-target)<.015 && Math.abs(speed)<.15)){
      value=target; speed=0;
    }else frame=requestAnimationFrame(tick);
    write(value,speed);
  }
  return (to,snap=false)=>{
    target=to;
    if(snap||reduceMotion.matches||document.hidden){
      cancelAnimationFrame(frame);frame=0;speed=0;value=target;write(value,0);
    }else if(!frame){last=performance.now();frame=requestAnimationFrame(tick)}
  };
}

function SquashToggle(root) {
  const handles=new WeakMap();
  function handle(input){
    if(handles.has(input))return handles.get(input);
    const el=input.parentElement;
    const move=spring((x,v)=>{
      el.style.setProperty('--knob',x+'px');
      el.style.setProperty('--stretch',Math.min(1.29,1+Math.abs(v)/920));
    },620,36);
    move(input.checked?20:0,true);
    handles.set(input,move);return move;
  }
  let drag;
  root.addEventListener('pointerdown',e=>{
    const el=e.target.closest('.switch'),input=el?.querySelector('input');
    if(!input||input.disabled||!e.isPrimary||e.button!==0)return;
    handle(input);el.classList.add('pressed');
    drag={input,el,x:e.clientX,from:input.checked?20:0,id:e.pointerId};
    el.setPointerCapture?.(e.pointerId);
  });
  root.addEventListener('pointermove',e=>{
    if(!drag||drag.id!==e.pointerId)return;
    const dx=e.clientX-drag.x;
    if(Math.abs(dx)>4)drag.moved=true;
    if(drag.moved)handle(drag.input)(clamp(drag.from+dx,0,20));
  });
  function end(e){
    if(!drag||e.pointerId!==drag.id)return;
    const {el,input,moved,from,x}=drag;drag=null;el.classList.remove('pressed');
    if(moved&&e.type==='pointerup'){
      const block=ev=>{ev.preventDefault();ev.stopImmediatePropagation();el.removeEventListener('click',block,true)};
      el.addEventListener('click',block,true);setTimeout(()=>el.removeEventListener('click',block,true),350);
      if((from+e.clientX-x>=10)!==input.checked){
        input.checked=!input.checked;
        input.dispatchEvent(new Event('change',{bubbles:true}));
      }
    }
    handle(input)(input.checked?20:0);
  }
  for(const name of ['pointerup','pointercancel','lostpointercapture'])root.addEventListener(name,end);
  root.addEventListener('change',e=>{
    if(!e.target.matches('.switch input'))return;
    if(!handles.has(e.target)){
      const move=handle(e.target);move(e.target.checked?0:20,true);
    }
    handle(e.target)(e.target.checked?20:0);vibrate(10);
  },true);
}

function HoldToConfirm(button,action,ms=950){
  const title=button.textContent;
  let timer=0,finished=false,id=null;
  const controller=new AbortController(), options={signal:controller.signal};
  button.classList.add('hold-action');
  button.setAttribute('aria-label',title+' · maintenir une seconde');
  button.style.setProperty('--hold-time',ms+'ms');
  const alt=document.createElement('button');
  alt.className='btn plain block';alt.textContent='Confirmer sans maintien';
  button.parentElement.after(alt);
  function reset(){
    clearTimeout(timer);timer=0;id=null;
    button.classList.remove('holding');
    if(!finished)button.textContent=title;
  }
  function finish(){
    if(finished||document.hidden||!button.isConnected||button.closest('.hidden'))return reset();
    finished=true;clearTimeout(timer);controller.abort();button.textContent='✓ Confirmé';
    vibrate(24);action();
  }
  function start(e){
    if(timer||finished||e.button!==0||e.isPrimary===false)return;
    id=e.pointerId;button.setPointerCapture?.(id);
    button.textContent='Maintenir…';button.classList.add('holding');
    timer=setTimeout(finish,ms);
  }
  button.addEventListener('pointerdown',start,options);
  button.addEventListener('pointermove',e=>{
    if(e.pointerId!==id)return;
    const r=button.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)reset();
  },options);
  for(const name of ['pointerup','lostpointercapture','pointercancel'])button.addEventListener(name,reset,options);
  button.addEventListener('contextmenu',e=>e.preventDefault(),options);
  button.addEventListener('click',e=>{if(e.detail===0)alt.click()},options);
  window.addEventListener('blur',reset,options);
  document.addEventListener('visibilitychange',reset,options);
  alt.addEventListener('click',()=>{
    reset();
    if(alt.dataset.armed)return finish();
    alt.dataset.armed='1';alt.textContent='Confirmer maintenant · '+title;
    alt.classList.add('danger');alt.classList.remove('plain');
  },options);
  return ()=>{reset();controller.abort()};
}

function MagneticButton(button,radius=85){
  const moveX=spring(x=>button.style.setProperty('--mx',x+'px'));
  const moveY=spring(y=>button.style.setProperty('--my',y+'px'));
  let active=false,frame=0;
  const home=()=>{if(active){moveX(0);moveY(0);active=false}};
  window.addEventListener('pointermove',e=>{
    if(e.pointerType==='touch'||reduceMotion.matches||frame)return;
    frame=requestAnimationFrame(()=>{
      frame=0;
      if(!button.offsetWidth)return home();
      const b=button.getBoundingClientRect(),dx=e.clientX-b.left-b.width/2,dy=e.clientY-b.top-b.height/2;
      const weight=Math.max(0,1-Math.hypot(Math.max(0,Math.abs(dx)-b.width/2),Math.max(0,Math.abs(dy)-b.height/2))/radius);
      if(!weight)return home();
      active=true;moveX(clamp(dx*.10,-9,9)*weight);moveY(clamp(dy*.17,-7,7)*weight);
    });
  },{passive:true});
  window.addEventListener('blur',home);document.addEventListener('pointerleave',home);
  reduceMotion.addEventListener?.('change',home);
}

function VelocityTilt(el,limit=8){
  let x=0,last=0,velocity=0,timer;
  const rotate=spring(deg=>el.style.rotate=deg+'deg',480,33);
  function reset(){clearTimeout(timer);velocity=last=0;rotate(0)}
  return {reset,move(next,now){
    if(reduceMotion.matches)return;
    if(last&&now>last){
      const dt=now-last;
      velocity=dt>120?0:velocity*.52+.48*(next-x)/Math.max(5,dt);
      rotate(clamp(velocity*5,-limit,limit));
    }
    last=now;x=next;clearTimeout(timer);timer=setTimeout(reset,65);
  }};
}

function SlidingTabs(nav){
  const lens=document.createElement('span');lens.className='tab-lens';lens.ariaHidden='true';nav.prepend(lens);
  const tilt=VelocityTilt(lens,3);
  let left=0,right=0,ready=false,drag=null,block=false;
  const paint=()=>{lens.style.transform='translate3d('+left+'px,0,0)';lens.style.width=Math.max(1,right-left)+'px'};
  const a=spring(x=>{left=x;paint()},485,38), b=spring(x=>{right=x;paint()},485,38);
  function place(button,x){
    if(!button||!button.offsetWidth||innerWidth>=900)return;
    const r=nav.getBoundingClientRect(),rect=button.getBoundingClientRect(),w=rect.width-4;
    const to=clamp(x==null?rect.left-r.left+2:x-r.left-w/2,2,r.width-w-2);
    const stretch=Math.min(13,Math.abs(to-left)*.13);
    if(ready&&stretch>1&&!reduceMotion.matches){

      if(to>left)b(to+w+stretch);else a(to-stretch);
      cancelAnimationFrame(place.frame);
      place.frame=requestAnimationFrame(()=>{a(to);b(to+w)});
    }else{cancelAnimationFrame(place.frame);a(to,!ready);b(to+w,!ready)}
    ready=true;lens.classList.add('ready');
  }
  const current=()=>place(nav.querySelector('button.active'));
  const buttons=[...nav.querySelectorAll('button')];
  const at=x=>buttons.filter(t=>t.offsetWidth).sort((a,b)=>Math.abs(a.getBoundingClientRect().left+a.offsetWidth/2-x)-Math.abs(b.getBoundingClientRect().left+b.offsetWidth/2-x))[0];
  const observer=new ResizeObserver(current);observer.observe(nav);buttons.forEach(t=>observer.observe(t));
  nav.addEventListener('pointerdown',e=>{
    if(innerWidth>=900||!e.isPrimary||e.button!==0)return;
    drag={id:e.pointerId,x:e.clientX};tilt.move(e.clientX,e.timeStamp);
  });
  nav.addEventListener('pointermove',e=>{
    if(!drag||drag.id!==e.pointerId)return;
    if(!drag.moved&&Math.abs(e.clientX-drag.x)<7)return;
    drag.moved=true;nav.setPointerCapture?.(e.pointerId);
    nav.classList.add('dragging');place(at(e.clientX),e.clientX);tilt.move(e.clientX,e.timeStamp);
  });
  const end=e=>{
    if(!drag||drag.id!==e.pointerId)return;
    const moved=drag.moved;drag=null;tilt.reset();nav.classList.remove('dragging');
    if(moved&&e.type==='pointerup'){
      block=true;setTimeout(()=>block=false,320);at(e.clientX)?.click();vibrate(8);
    }
    current();
  };
  window.addEventListener('pointerup',end);window.addEventListener('pointercancel',end);
  nav.addEventListener('click',e=>{if(block&&e.detail){block=false;e.stopImmediatePropagation()}},true);
  current();return current;
}

function SkeletonReveal(root){
  function show(img,ok){
    if(!img.matches?.('.tile img'))return;
    img.classList.add(ok?'loaded':'missing');
    if(!ok){img.alt='Aperçu indisponible';return}
    if(!reduceMotion.matches&&img.animate&&img.getBoundingClientRect().top<innerHeight){
      img.animate([{clipPath:'inset(0 100% 0 0)',opacity:.45},{clipPath:'inset(0 0% 0 0)',opacity:1}],{duration:285,easing:'ease-out'});
    }
  }
  root.addEventListener('load',e=>show(e.target,true),true);
  root.addEventListener('error',e=>show(e.target,false),true);
}

function OriginAwareMenu(sheet){
  let origin,animation,closing=false;
  document.addEventListener('click',e=>{
    const el=e.target.closest?.('button,[role=button],.tile');
    if(el&&!sheet.contains(el))origin={rect:el.getBoundingClientRect(),time:performance.now()};
  },true);
  return {open(){
    if(closing&&animation?.playState==='running'){closing=false;animation.onfinish=null;animation.reverse();return}
    animation?.cancel();closing=false;
    if(!sheet.animate||reduceMotion.matches)return;
    const r=sheet.getBoundingClientRect(),o=origin&&performance.now()-origin.time<900?origin.rect:null;
    const x=o?o.left+o.width/2-r.left-r.width/2:0,y=o?o.top+o.height/2-r.top-r.height/2:r.height*.15;
    animation=sheet.animate([{transform:'translate('+x+'px,'+y+'px) scale('+(o ? .14 : .94)+')',opacity:0},{transform:'translate(0,0) scale(1)',opacity:1}],{duration:285,easing:'cubic-bezier(.18,.8,.23,1)'});
    [...sheet.querySelectorAll('button:not(.sheet-x),.lrow')].slice(0,6).forEach((el,i)=>el.animate([{opacity:0,transform:'translateY(5px)'},{opacity:1,transform:'none'}],{duration:155,delay:35+i*22,fill:'backwards'}));
  },close(done){
    if(!animation||reduceMotion.matches||sheet.parentElement.classList.contains('hidden'))return done();
    if(closing)return;
    closing=true;animation.onfinish=()=>{if(closing){closing=false;done()}};
    animation.playbackRate=-1.55;animation.play();
  }};
}

function ExpandableSearch(root,onSearch){
  const input=root.querySelector('input'),btn=root.querySelector('button'),cancel=root.querySelector('[data-clear]');
  let timer;
  function toggle(open){
    root.classList.toggle('expanded',open);btn.setAttribute('aria-expanded',String(open));
    input.tabIndex=cancel.tabIndex=open?0:-1;
    if(open)input.focus();else{input.blur();btn.focus({preventScroll:true})}
  }
  function clear(){clearTimeout(timer);input.value='';onSearch('');toggle(false)}
  btn.onclick=()=>toggle(!root.classList.contains('expanded'));
  cancel.onclick=clear;
  input.oninput=()=>{clearTimeout(timer);timer=setTimeout(()=>onSearch(input.value.trim().toLocaleLowerCase('fr')),110)};
  input.onkeydown=e=>{if(e.key==='Escape'){e.stopPropagation();clear()}};
  return ()=>{clearTimeout(timer);input.value='';root.classList.remove('expanded');btn.setAttribute('aria-expanded','false');input.tabIndex=cancel.tabIndex=-1};
}

function MorphingProgressButton(wrap,strong){
  const button=wrap.querySelector('[data-sprun="'+Number(strong)+'"]');
  if(!button)return;
  const from=button.getBoundingClientRect();
  const panel=document.createElement('div');panel.className='sp-prog';
  wrap.replaceChildren(panel);panel.append(button);button.disabled=true;
  button.className='morph-track';button.removeAttribute('data-sprun');
  button.innerHTML='<span id="spBar"></span>';button.setAttribute('role','progressbar');button.setAttribute('aria-label','Optimisation');
  panel.insertAdjacentHTML('beforeend','<div class="row"><div id="spTxt" class="muted small grow" role="status">Préparation…</div><button class="btn ghost sm" id="spStop">Arrêter</button></div>');
  const to=button.getBoundingClientRect();
  if(!reduceMotion.matches&&button.animate&&to.width){
    button.animate([{transform:'translate('+(from.x-to.x)+'px,'+(from.y-to.y)+'px) scale('+from.width/to.width+','+from.height/to.height+')',background:'var(--accent)'},{transform:'none',background:'var(--line)'}],{duration:320,easing:'cubic-bezier(.2,.8,.2,1)'});
  }
  return j=>{
    const ok=j.done===j.total&&!j.failed&&!j.issue;
    button.removeAttribute('role');button.removeAttribute('aria-label');button.classList.add('settled');
    button.textContent=ok?'✓ Traitement terminé':'Voir le bilan';
    if(ok)vibrate(18);
    return button.getAnimations?.().find(a=>a.transitionProperty==='height')?.finished.catch(()=>{});
  };
}

const motionMenu=OriginAwareMenu($('#sheet'));
const alignTabs=SlidingTabs($('nav.tabs'));
SquashToggle(document);
SkeletonReveal(document);
MagneticButton($('#btnContinue'));
let stopHolding, sheetScrollY=0;

function openSheet(html) {
  stopHolding?.();stopHolding=null;
  const s = $('#sheet'); s.onclick = null;
  s.innerHTML = '<button class="sheet-x" data-close aria-label="Fermer"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button><div class="grab"></div>' + html;
  if (!document.documentElement.classList.contains('sheet-open')) { sheetScrollY = window.scrollY; document.body.style.top = -sheetScrollY + 'px'; document.documentElement.classList.add('sheet-open'); }
  $('#sheetBg').classList.remove('hidden'); s.scrollTop = 0;motionMenu.open();
}
function closeSheet() {
  stopHolding?.();stopHolding=null;
  motionMenu.close(hideSheet);
}
function hideSheet() {
  $('#sheetBg').classList.add('hidden'); $('#sheet').onclick = null;
  if (document.documentElement.classList.contains('sheet-open')) { document.documentElement.classList.remove('sheet-open'); document.body.style.top = ''; window.scrollTo(0, sheetScrollY); }
}
$('#sheetBg').addEventListener('click', e => { if (e.target.id === 'sheetBg' || e.target.closest('[data-close]')) closeSheet(); });
function confirmSheet(title, text, okLabel, fn) {
  openSheet(`<h3>${title}</h3><p class="muted">${text}</p><div class="row nowrap"><button class="btn plain grow" data-close>Annuler</button><button class="btn danger grow" id="cfOk">${okLabel}</button></div>`);
  stopHolding=HoldToConfirm($('#cfOk'),()=>{closeSheet();fn()});
}

/* =========================================================
   Export : ZIP, partage, CSV, sauvegarde
   ========================================================= */
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
async function crcBlob(blob) {
  let c = 0xFFFFFFFF; const CH = 4 << 20;
  for (let o = 0; o < blob.size; o += CH) { const b = new Uint8Array(await blob.slice(o, o + CH).arrayBuffer()); for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 255] ^ (c >>> 8); }
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function dos(t) { const d = new Date(t); return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date: ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() }; }
async function buildZip(entries, onProg) {
  const enc = new TextEncoder(), parts = [], central = []; let offset = 0;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i], name = enc.encode(e.name), crc = await crcBlob(e.blob), size = e.blob.size, { time, date } = dos(e.date);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
    lh.setUint16(10, time, true); lh.setUint16(12, date, true); lh.setUint32(14, crc, true); lh.setUint32(18, size, true); lh.setUint32(22, size, true);
    lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    parts.push(lh.buffer, name, e.blob);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
    ch.setUint16(12, time, true); ch.setUint16(14, date, true); ch.setUint32(16, crc, true); ch.setUint32(20, size, true); ch.setUint32(24, size, true);
    ch.setUint16(28, name.length, true); ch.setUint16(30, 0, true); ch.setUint16(32, 0, true); ch.setUint16(34, 0, true); ch.setUint16(36, 0, true); ch.setUint32(38, 0, true); ch.setUint32(42, offset, true);
    central.push(ch.buffer, name);
    offset += 30 + name.length + size;
    if (onProg) onProg(i + 1, entries.length);
  }
  const cdSize = central.reduce((s, b) => s + b.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true); end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}
const safeName = s => s.replace(/[\\/:*?"<>|]/g, '_').trim() || 'Photos';
async function exportZip(list, title, byAlbum) {
  const avail = list.filter(p => origOf(p.id)), missing = list.length - avail.length;
  if (!avail.length) { toast('Originaux non chargés : réimporte ces photos (ou active « Garder les originaux » dans les réglages)', { ms: 5000 }); return; }
  const total = avail.reduce((s, p) => s + p.size, 0);
  if (total > 3.9e9) { toast('Trop gros pour un seul ZIP (> 4 Go) : exporte album par album'); return; }
  const entries = [], used = new Set();
  const add = (folder, p) => {
    let n = `${folder}/${safeName(p.name)}`, k = 1;
    while (used.has(n.toLowerCase())) { n = `${folder}/${safeName(p.name).replace(/(\.[^.]*)?$/, m => `_${k}${m}`)}`; k++; }
    used.add(n.toLowerCase()); entries.push({ name: n, blob: origOf(p.id), date: p.date });
  };
  for (const p of avail) {
    if (byAlbum && p.albums.length) p.albums.forEach(aid => { const a = albums.find(x => x.id === aid); if (a) add(safeName(a.name), p); });
    else if (byAlbum && p.fav) add('Favoris', p);
    else add(safeName(title), p);
  }
  openSheet(`<h3>Préparation du ZIP…</h3><div class="progress"><div id="zipBar"></div></div><div class="muted small" id="zipTxt"></div>`);
  try {
    const blob = await buildZip(entries, (i, n) => { const b = $('#zipBar'); if (b) b.style.width = (i / n * 100) + '%'; const t = $('#zipTxt'); if (t) t.textContent = `${i} / ${n}`; });
    offerFile(blob, `${safeName(title)}-${dayKey()}.zip`, missing ? `${missing} photo(s) ignorée(s) : originaux non chargés.` : '');
  } catch (e) { closeSheet(); toast('Échec de la création du ZIP'); }
}
function offerFile(blob, name, note = '') {
  if (NATIVE) {   // appli : menu Partager d'iOS (Enregistrer dans Fichiers, AirDrop…)
    const rd = new FileReader();
    rd.onload = () => native('saveFile', { name, data: String(rd.result).split(',')[1] || '' }).catch(e => toast(e.message));
    rd.readAsDataURL(blob); closeSheet(); return;
  }
  const file = new File([blob], name, { type: blob.type });
  const canShare = !isFine() && navigator.canShare && navigator.canShare({ files: [file] });
  openSheet(`<h3>Fichier prêt</h3><p class="muted">${esc(name)} · ${fmtSize(blob.size)}${note ? '<br>' + esc(note) : ''}</p>
    ${canShare ? '<button class="btn block" id="ofShare">Enregistrer / partager…</button><div style="height:8px"></div>' : ''}
    <button class="btn ${canShare ? 'secondary' : ''} block" id="ofDl">Télécharger</button>`);
  if (canShare) $('#ofShare').addEventListener('click', async () => { try { await navigator.share({ files: [file] }); closeSheet(); } catch (e) { if (e.name !== 'AbortError') toast('Partage impossible, essaie Télécharger'); } });
  $('#ofDl').addEventListener('click', () => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 10000); closeSheet();
  });
}
async function sharePhotos(list) {
  if (NATIVE && list.some(p => isPh(p.id))) {
    const ids = list.filter(p => isPh(p.id)).map(p => p.id.slice(3));
    try { await native('photos.share', { ids: ids.slice(0, 200) }); } catch (e) { toast(e.message); }
    return;
  }
  const fl = list.map(p => { const o = origOf(p.id); return o ? (o instanceof File ? o : new File([o], p.name, { type: p.type || o.type })) : null; }).filter(Boolean);
  if (!fl.length) { toast('Originaux non chargés : réimporte ces photos pour les partager'); return; }
  if (!(navigator.canShare && navigator.canShare({ files: fl.slice(0, 1) }))) { toast('Partage non disponible ici : utilise le ZIP'); return; }
  const batch = fl.slice(0, 100);
  try { await navigator.share({ files: batch }); if (fl.length > 100) toast('Les 100 premières ont été partagées (limite iOS)'); }
  catch (e) { if (e.name !== 'AbortError') toast('Partage impossible : essaie le ZIP'); }
}
function exportSession() {
  const data = { app: 'tri-galerie', version: 2, exportedAt: new Date().toISOString(), settings: S, albums,
    photos: [...P.values()].map(p => ({ id: p.id, name: p.name, size: p.size, date: p.date, status: p.status, fav: p.fav, albums: p.albums, done: p.done })) };
  offerFile(new Blob([JSON.stringify(data)], { type: 'application/json' }), `sauvegarde-tri-${dayKey()}.json`);
}
$('#jsonInput').addEventListener('change', async () => {
  const f = $('#jsonInput').files[0]; $('#jsonInput').value = ''; if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (data.app !== 'tri-galerie') throw 0;
    for (const a of data.albums || []) if (!albums.some(x => x.id === a.id)) { albums.push(a); DB.put('albums', a).catch(() => {}); }
    let applied = 0, later = 0;
    for (const r of data.photos || []) {
      const dec = { status: r.status || null, fav: !!r.fav, albums: r.albums || [], done: !!r.done };
      const p = P.get(r.id);
      if (p) { Object.assign(p, dec); markDirty(p.id); applied++; } else { pending[r.id] = dec; later++; }
    }
    kvSave('pending', pending);
    renderAll(); renderAlbumBar();
    toast(`Sauvegarde restaurée : ${applied} appliquée(s)` + (later ? `, ${later} en attente d’import` : ''), { ms: 4000 });
  } catch (e) { toast('Fichier de sauvegarde invalide'); }
});
function exportSheet() {
  if (NATIVE) return nativeExportSheet();
  const kept = [...P.values()].filter(p => p.status === 'keep');
  const favs = [...P.values()].filter(p => p.fav);
  const av = l => l.filter(p => origOf(p.id)).length;
  openSheet(`<h3>Exporter et sauvegarder</h3>
    <div class="card" style="padding:0 14px">
      <button class="opt" data-ex="kept"><span class="grow">Photos gardées en ZIP<small>Un dossier par album · ${av(kept)}/${kept.length} disponibles</small></span>${IC.chev}</button>
      <button class="opt" data-ex="favzip"><span class="grow">Favoris en ZIP<small>${av(favs)}/${favs.length} disponibles</small></span>${IC.chev}</button>
      <button class="opt" data-ex="favshare"><span class="grow">Enregistrer les favoris dans Photos<small>Via le menu Partager</small></span>${IC.chev}</button>
      <button class="opt" data-ex="csv"><span class="grow">Liste de suppression (CSV)</span>${IC.chev}</button>
    </div>
    <div class="section-title"><span>Sauvegarde de mes choix</span></div>
    <div class="card" style="padding:0 14px">
      <button class="opt" data-ex="save"><span class="grow">Exporter une sauvegarde<small>Décisions + albums, sans les photos (fichier léger)</small></span>${IC.chev}</button>
      <button class="opt" data-ex="restore"><span class="grow">Restaurer une sauvegarde</span>${IC.chev}</button>
    </div>
    <p class="muted small">« Disponibles » = photos dont l'original est chargé (importées depuis l'ouverture de l'appli, ou gardées grâce au réglage « Garder les originaux »).</p>`);
  $('#sheet').onclick = e => {
    const b = e.target.closest('[data-ex]'); if (!b) return;
    const k = b.dataset.ex;
    if (k === 'kept') exportZip(kept, 'Gardées', true);
    if (k === 'favzip') exportZip(favs, 'Favoris', false);
    if (k === 'favshare') { closeSheet(); sharePhotos(favs); }
    if (k === 'csv') { closeSheet(); $('#btnCsv').click(); }
    if (k === 'save') exportSession();
    if (k === 'restore') { closeSheet(); $('#jsonInput').click(); }
  };
}

/* =========================================================
   Réglages
   ========================================================= */
function applyTheme() {
  if (S.theme === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.dataset.theme = S.theme;
  const dark = S.theme === 'dark' || (S.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelector('meta[name=theme-color]').content = dark ? '#000000' : '#f5f5f7';
}
async function settingsSheet() {
  const sl = (k, label, min, max, hint, unit = '') => `<div class="setting"><div class="top"><span>${label}</span><b id="sv-${k}">${S[k]}${unit}</b></div><input type="range" min="${min}" max="${max}" value="${S[k]}" data-k="${k}" data-unit="${unit}"><div class="muted small">${hint}</div></div>`;
  const sw2 = (k, label, hint) => `<div class="setting"><label class="top"><span>${label}</span><span class="switch"><input type="checkbox" data-t="${k}" ${S[k] ? 'checked' : ''}><span></span></span></label>${hint ? `<div class="muted small">${hint}</div>` : ''}</div>`;
  let storage = '';
  try { if (navigator.storage && navigator.storage.estimate) { const e = await navigator.storage.estimate(); storage = `${fmtSize(e.usage || 0)} utilisés sur ${fmtSize(e.quota || 0)} disponibles`; } } catch (e) {}
  openSheet(`<h3>Réglages</h3>
    <div class="seg" id="themeSeg">${[['auto', 'Auto'], ['light', 'Clair'], ['dark', 'Sombre']].map(([k, l]) => `<button data-th="${k}" class="${S.theme === k ? 'active' : ''}">${l}</button>`).join('')}</div>
    <div class="card" style="padding:4px 16px">
      ${sl('sim', 'Sensibilité doublons', 0, 20, 'Plus haut = regroupe des photos plus différentes. 10 est un bon équilibre.')}
      ${sl('burst', 'Fenêtre rafale', 0, 30, 'Photos prises à moins de N secondes et assez proches = même groupe.', ' s')}
      ${sl('blur', 'Seuil de flou', 5, 200, 'Plus haut = plus de photos jugées floues.')}
      ${sl('dark', 'Seuil « trop sombre »', 5, 90, 'Luminosité moyenne en dessous de laquelle une photo est sombre.')}
      ${sl('bright', 'Seuil « surexposée »', 170, 252, 'Luminosité moyenne au-dessus de laquelle une photo est brûlée.')}
    </div>
    <div class="card" style="padding:4px 16px">
      ${NATIVE ? `${sw2('nVideos', 'Inclure les vidéos', 'Les vidéos apparaissent aussi dans le tri (durée et taille affichées).')}
      ${sw2('vibrate', 'Retour haptique au swipe', 'Un petit « clic » sous le doigt à chaque décision.')}
      <button class="opt" data-nsettings style="border-top:1px solid var(--line)"><span class="grow">Accès aux photos<small>Réglages › Tri › Photos › Accès complet</small></span>${IC.chev}</button>` : `${sw2('keepOrig', 'Garder les originaux dans l’appli', 'Permet le ZIP et l’affichage en pleine qualité après fermeture, mais prend autant de place que les photos. Désactivé : seules les miniatures sont gardées.')}
      ${sw2('vibrate', 'Vibration au swipe', 'Android uniquement (l’iPhone ne le permet pas aux sites web).')}`}
    </div>
    <div class="card" style="padding:0 14px">
      <button class="opt" id="stExport"><span class="grow">Exporter et sauvegarder</span>${IC.chev}</button>
      <button class="opt" id="stTastes"><span class="grow">Ce que Tri a appris</span>${IC.chev}</button>
      <button class="opt" id="stOnb"><span class="grow">Revoir l’introduction</span>${IC.chev}</button>
      <button class="opt" id="stReset" style="color:var(--danger)"><span class="grow">Réinitialiser l’appli</span></button>
    </div>
    <p class="muted small" style="text-align:center">${storage ? 'Stockage : ' + storage + '<br>' : ''}Tout reste sur ton appareil.</p>`);
  $$('#sheet input[type=range]').forEach(r => {
    r.addEventListener('input', () => { $('#sv-' + r.dataset.k).textContent = r.value + r.dataset.unit; });
    r.addEventListener('change', () => { S[r.dataset.k] = +r.value; saveSettings(); for (const p of P.values()) p.q = quality(p); computeGroups(); sw.built = false; renderAll(); });
  });
  $$('#sheet [data-t]').forEach(c => c.addEventListener('change', async () => {
    S[c.dataset.t] = c.checked; saveSettings();
    if (c.dataset.t === 'keepOrig' && c.checked && files.size) {
      const items = []; for (const [id, f] of files) { if (!P.has(id)) continue; origs.set(id, f); }
      try {
        const all = await DB.all('blobs');
        for (const b of all) if (files.has(b.id)) { b.orig = files.get(b.id); items.push(b); }
        await DB.put('blobs', items); toast(`${items.length} original(aux) enregistré(s)`);
      } catch (e) { toast('Stockage plein : impossible de garder les originaux'); }
    }
    if (c.dataset.t === 'keepOrig' && !c.checked) {
      try { const all = await DB.all('blobs'); const items = all.filter(b => b.orig).map(b => ({ id: b.id, thumb: b.thumb })); await DB.put('blobs', items); origs.clear(); toast('Originaux retirés du stockage de l’appli'); } catch (e) {}
    }
  }));
  $('#themeSeg').addEventListener('click', e => { const b = e.target.closest('[data-th]'); if (!b) return; S.theme = b.dataset.th; saveSettings(); applyTheme(); $$('#themeSeg button').forEach(x => x.classList.toggle('active', x === b)); });
  $('#stExport').addEventListener('click', exportSheet);
  $('#stTastes').addEventListener('click', tastesSheet);
  $('#stOnb').addEventListener('click', () => onboarding(0));
  let armed = false;
  $('#stReset').addEventListener('click', async e => {
    const b = e.currentTarget;
    if (!armed) { armed = true; b.querySelector('span').textContent = 'Touche encore pour TOUT effacer (photos, choix, albums)'; return; }
    try { await DB.clear(['photos', 'blobs', 'albums', 'kv']); } catch (err) {}
    location.reload();
  });
}
$('#btnSettings').addEventListener('click', settingsSheet);

/* =========================================================
   Introduction (3 écrans)
   ========================================================= */

/* ---------- Tuto de bienvenue (une fois par appareil) ---------- */
function welcomeTour(opts, force) {
  const KEY = 'tour.' + opts.key;
  try { if (!force && localStorage.getItem(KEY)) return; } catch (e) { return; }
  if (document.getElementById('tourWrap')) return;
  if (!document.getElementById('tourCss')) {
    const st = document.createElement('style'); st.id = 'tourCss';
    st.textContent = `#tourWrap{position:fixed;inset:0;z-index:9999;display:flex;align-items:flex-end;justify-content:center;background:rgba(0,0,0,.42);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);animation:tourIn .25s ease-out}
#tourCard{width:100%;max-width:480px;background:#fff;color:#1c1c1e;border-radius:28px 28px 0 0;padding:26px 24px calc(env(safe-area-inset-bottom,0px) + 22px);box-shadow:0 -10px 40px rgba(0,0,0,.18);font:16px/1.45 -apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui,sans-serif}
@media (min-width:600px){#tourWrap{align-items:center}#tourCard{border-radius:28px}}
@media (prefers-color-scheme:dark){#tourCard{background:#1c1c1e;color:#f2f2f7}#tourCard .tr-txt{color:#aeaeb2}#tourCard .tr-skip{color:#aeaeb2}#tourCard .tr-dots i{background:#48484a}}
#tourCard .tr-track{display:flex;transition:transform .32s cubic-bezier(.2,.8,.2,1);touch-action:pan-y}
#tourCard .tr-slide{flex:0 0 100%;text-align:center;padding:0 4px}
#tourCard .tr-ic{width:76px;height:76px;margin:6px auto 16px;border-radius:22px;display:grid;place-items:center;font-size:40px;background:color-mix(in srgb,var(--tr-c) 16%,transparent)}
#tourCard h2{margin:0 0 8px;font-size:23px;line-height:1.2;letter-spacing:-.01em}
#tourCard .tr-txt{margin:0 auto;max-width:34ch;color:#636366;font-size:16px}
#tourCard .tr-dots{display:flex;justify-content:center;gap:7px;margin:22px 0 18px}#tourCard .tr-dots i{width:7px;height:7px;border-radius:50%;background:#d1d1d6;transition:all .2s}#tourCard .tr-dots i.on{width:20px;border-radius:4px;background:var(--tr-c)}
#tourCard .tr-row{display:flex;gap:10px;align-items:center}
#tourCard .tr-go{flex:1;height:52px;border:0;border-radius:16px;background:var(--tr-c);color:#fff;font:600 17px/1 inherit;cursor:pointer}
#tourCard .tr-skip{height:52px;padding:0 14px;border:0;background:none;color:#8e8e93;font:500 16px/1 inherit;cursor:pointer}
@keyframes tourIn{from{opacity:0}}
@media (prefers-reduced-motion:reduce){#tourWrap{animation:none}#tourCard .tr-track{transition:none}}`;
    document.head.appendChild(st);
  }
  const S = opts.slides; let i = 0;
  const w = document.createElement('div'); w.id = 'tourWrap'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-modal', 'true'); w.setAttribute('aria-label', 'Présentation');
  w.style.setProperty('--tr-c', opts.accent || '#007aff');
  const e = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  w.innerHTML = `<div id="tourCard"><div style="overflow:hidden"><div class="tr-track">${S.map(s => `<div class="tr-slide"><div class="tr-ic">${s.icon}</div><h2>${e(s.title)}</h2><p class="tr-txt">${e(s.text)}</p></div>`).join('')}</div></div>
    <div class="tr-count" role="status" aria-atomic="true"></div><div class="tr-dots" aria-hidden="true">${S.map(() => '<i></i>').join('')}</div><div class="tr-row"><button class="tr-skip">Passer</button><button class="tr-go">Suivant</button></div></div>`;
  document.body.appendChild(w);
  const track = w.querySelector('.tr-track'), go = w.querySelector('.tr-go'), skip = w.querySelector('.tr-skip');
  const draw = () => {
    track.querySelectorAll('.tr-slide').forEach((slide,n)=>slide.setAttribute('aria-hidden',String(n !== i)));
    const count = w.querySelector('.tr-count');
    count.textContent = 'Étape ' + (i + 1) + ' sur ' + S.length;
    count.setAttribute('aria-label', count.textContent + ' · ' + S[i].title);
    track.style.transform = `translateX(${-i * 100}%)`; w.querySelectorAll('.tr-dots i').forEach((d, k) => d.classList.toggle('on', k === i)); go.textContent = i === S.length - 1 ? (opts.done || 'C’est parti') : 'Suivant'; skip.style.visibility = i === S.length - 1 ? 'hidden' : 'visible'; };
  const close = () => { try { localStorage.setItem(KEY, '1'); } catch (er) {} w.remove(); };
  go.onclick = () => { if (i < S.length - 1) { i++; draw(); } else close(); };
  skip.onclick = close;
  let x0 = null;
  track.addEventListener('touchstart', ev => { x0 = ev.touches[0].clientX; }, { passive: true });
  track.addEventListener('touchend', ev => { if (x0 == null) return; const dx = ev.changedTouches[0].clientX - x0; if (dx < -40 && i < S.length - 1) i++; else if (dx > 40 && i > 0) i--; x0 = null; draw(); });
  draw(); setTimeout(() => go.focus(), 50);
}
const TRI_TOUR = () => ({ key: 'tri1', accent: '#0a7cff', slides: [
  { icon: '👋', title: 'Bienvenue sur Tri', text: 'Fais le ménage dans ta galerie en quelques minutes, une photo à la fois.' },
  { icon: '👆', title: 'Trie au pouce', text: 'Vers la droite pour garder, vers la gauche pour jeter, vers le haut pour un favori, vers le bas pour plus tard. Tu peux toujours annuler avec ↶.' },
  { icon: '✨', title: 'Nettoyage malin', text: 'L’accueil repère les doublons, les photos floues, les captures d’écran et « Les plus lourdes » pour libérer vite de la place.' },
  { icon: '🗂️', title: 'Par mois et en albums', text: 'Reprends ta galerie mois par mois et range tes photos dans des albums. Glisse le doigt sur le menu du bas pour changer d’onglet.' },
  { icon: '🔒', title: '100 % privé', text: 'Tout est analysé sur ton téléphone. Aucune photo n’est envoyée sur Internet, et il n’y a pas de compte.' },
  NATIVE ? { icon: '🗑️', title: 'Tu gardes le dernier mot', text: 'Quand tu vides la corbeille de Tri, iOS te demande confirmation, puis les photos partent dans « Supprimés récemment » de Photos.' }
         : { icon: '🗑️', title: 'Une limite à connaître', text: 'Un site ne peut pas supprimer tes photos : Tri prépare la liste et tu supprimes dans Photos. Pour l’installer, Safari › Partager › Sur l’écran d’accueil.' },
] });
function onboarding() { welcomeTour(TRI_TOUR(), true); }

/* =========================================================
   Confettis
   ========================================================= */
function confetti() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const c = $('#confetti'), x = c.getContext('2d'); c.classList.remove('hidden');
  c.width = innerWidth * devicePixelRatio; c.height = innerHeight * devicePixelRatio; x.scale(devicePixelRatio, devicePixelRatio);
  const cols = ['#ff3b30', '#ffcc00', '#34c759', '#0a7cff', '#af52de', '#ff9f0a'];
  const ps = Array.from({ length: 140 }, () => ({ x: innerWidth / 2, y: innerHeight * 0.4, vx: (Math.random() - .5) * 14, vy: -Math.random() * 14 - 4, r: Math.random() * 6 + 4, c: cols[Math.floor(Math.random() * cols.length)], a: Math.random() * 6 }));
  const t0 = performance.now();
  const step = t => {
    x.clearRect(0, 0, innerWidth, innerHeight);
    ps.forEach(p => { p.vy += 0.4; p.x += p.vx; p.y += p.vy; p.a += 0.15; x.save(); x.translate(p.x, p.y); x.rotate(p.a); x.fillStyle = p.c; x.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); x.restore(); });
    if (t - t0 < 1800) requestAnimationFrame(step); else { x.setTransform(1, 0, 0, 1, 0, 0); c.classList.add('hidden'); }
  };
  requestAnimationFrame(step);
}


/* =========================================================
   Appli native (AltStore) : photothèque complète, vraie suppression
   ========================================================= */
let anLock = Promise.resolve();
const analyzeLocked = blob => { const p = anLock.then(() => analyzeImage(blob,true)); anLock = p.catch(() => {}); return p; };   // le canevas d'analyse est partagé

function setupNative() {
  document.documentElement.classList.add('native');
  const card = $('#importCard');
  card.querySelector('p').textContent = 'Tri lit directement ta photothèque : pas de sélection, pas de limite. Doublons, photos floues et captures sont repérés sur ton iPhone, aucune photo n’est envoyée sur Internet.';
  card.querySelector('.row').innerHTML = `<button class="btn" data-nimport>${svg('<path d="M12 5v14M5 12h14"/>')}Analyser toute ma galerie</button>`;
  const tips = card.querySelector('.tips');
  if (tips) { tips.classList.remove('coarse-only'); tips.innerHTML = '<li>La première analyse peut prendre quelques minutes s’il y a beaucoup de photos. Les suivantes ne traitent que les nouvelles.</li><li>Ce que tu supprimes passe par « Supprimés récemment » dans Photos : tu as 30 jours pour changer d’avis.</li>'; }
  const drop = $('#drop'); if (drop) drop.remove();
  $$('[data-pick]').forEach(b => { if (b.closest('#importCard')) return; b.removeAttribute('data-pick'); b.setAttribute('data-nimport', ''); b.setAttribute('aria-label', 'Actualiser depuis Photos'); if (b.lastChild && b.lastChild.nodeType === 3) b.lastChild.textContent = 'Actualiser'; });
  // Corbeille : vraie suppression dans Photos (remplace la suppression guidée)
  const g = $('#btnGuided'), g2 = g.cloneNode(true); g.replaceWith(g2); g2.textContent = 'Supprimer de Photos'; g2.addEventListener('click', nativeDelete);
  const h = $('#btnHowDelete'), h2 = h.cloneNode(true); h.replaceWith(h2); h2.textContent = 'Comment ça marche ?'; h2.addEventListener('click', nativeHelp);
  $('#btnCopy').classList.add('hidden');
}

async function importNative(opt = {}) {
  if(spLock&&!opt.optimisation)return false;
  if(importing){if(!opt.quiet)toast('Une analyse est déjà en cours');return false}
  importing=true;cancelImport=false;
  try{return await scanNative(opt)}
  catch(e){toast('Analyse interrompue. Vérifie le stockage et l’accès à Photos puis actualise.');return false}
  finally{importing=false;$('#progressCard').classList.add('hidden')}
}
async function scanNative(opt){
  const videos=S.nVideos!==false;
  const r=await native('photos.list',{videos});
  if(!r?.granted){if(!opt.quiet)nativeAccessSheet();return false}
  const list=r.assets;
  if(!Array.isArray(list)||list.length!==r.count||list.some(a=>!a||typeof a.id!=='string'||!a.id||!['i','v'].includes(a.k)))throw Error('catalogue');
  const present=new Set(list.map(a=>'ph:'+a.id));
  if(present.size!==list.length)throw Error('identifiants');
  if(r.limited===false&&list.length>0){
    const gone=[...P.keys()].filter(id=>isPh(id)&&(videos||P.get(id)?.kind!=='video')&&!present.has(id));
    if(gone.length)await removePhotos(gone,true,true);
  }
  for(const a of list){
    const p=P.get('ph:'+a.id);if(!p)continue;
    if(a.fav&&!p.fav){p.fav=true;markDirty(p.id)}
    if(!!a.live!==!!p.live){p.live=!!a.live;markDirty(p.id)}
  }
  const todo = list.filter(a => !P.has('ph:' + a.id)).sort((a, b) => b.d - a.d);   // les plus récentes d'abord
  if(!todo.length){
    S.nLastScan=Date.now();saveSettings();sw.built=false;rebuild();renderAll();
    if(!opt.quiet)toast(r.limited?'Accès partiel à Photos':'Aucune nouvelle photo');
    return true;
  }
  show('home');
  $('#importCard').classList.add('hidden');$('#progressCard').classList.remove('hidden');
  let added=0,failed=0,done=0;
  const total=todo.length;
  $('#progText').textContent='Analyse des miniatures';
  $('#progCount').textContent='0/'+total;$('#progBar').style.width='0';
  const one = async a => {
    const id = 'ph:' + a.id, video = a.k === 'v';
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),45000);
    let res,blob;
    try{
      res=await fetch(phUrl('thumb',id,THUMB),{signal:controller.signal});
      if(!res.ok)throw Error('miniature');
      blob=await res.blob();
    }finally{clearTimeout(timeout)}
    const size = +(res.headers.get('x-size') || 0);
    let name = ''; try { name = decodeURIComponent(res.headers.get('x-name') || ''); } catch (e) {}
    const an = video ? { thumb: blob, lum: 128, clipLo: 0, clipHi: 0, sharp: 999, h1: 0, h2: 0 } : await analyzeLocked(blob);
    delete an.thumb;
    const rec = Object.assign({ id, name: name || `${video ? 'VID' : 'IMG'}_${dayKey(a.d)}`, size, type: video ? 'video/quicktime' : 'image/jpeg', kind: video ? 'video' : 'image',
      status: null, fav: !!a.fav, albums: [], done: false, addedAt: Date.now() }, an,
      { w: a.w, h: a.h, dur: a.dur || 0, date: a.d, dateExif: true, shot: !!a.shot, live: !!a.live, make: '' });
    rec.sha=id; // A similar thumbnail is not proof of byte-for-byte identity.
    rec.q=quality(rec);
    if(pending[id])Object.assign(rec,pending[id]);
    return rec;
  };
  for(let start=0;start<total&&!cancelImport;start+=24){
    const page=[];
    for(let i=start;i<Math.min(start+24,total)&&!cancelImport;i+=2){
      if(document.hidden){cancelImport=true;break}
      const pair=await Promise.allSettled(todo.slice(i,i+2).map(one));
      for(const item of pair){
        if(item.status==='fulfilled')page.push(item.value);else failed++;
        done++;
      }
      $('#progCount').textContent=done+'/'+total+' · '+failed+' en échec';
      $('#progBar').style.width=100*done/total+'%';
    }
    try{if(page.length)await DB.put('photos',page.map(strip))}
    catch(e){failed+=page.length;cancelImport=true;toast('Espace insuffisant pour enregistrer l’analyse.');break}
    for(const rec of page){
      addRecord(rec);thumbs.set(rec.id,phUrl('thumb',rec.id,THUMB));delete pending[rec.id];added++;
    }
    await sleep(0);
  }
  if(!cancelImport&&!failed){S.nLastScan=Date.now();saveSettings()}
  kvSave('pending',pending);
  importing=false;
  $('#progressCard').classList.add('hidden');
  rebuild();sw.built=false;renderAll();
  const parts = [plural(added, 'nouvelle photo analysée', 'nouvelles photos analysées')];
  if (failed) parts.push(`${failed} illisible(s) (iCloud indisponible ?)`);
  if (cancelImport) parts.push('analyse interrompue, touche « Actualiser » pour reprendre');
  toast(parts.join(' · '), { ms: 4000 });
  return !failed && !cancelImport;
}

function nativeAccessSheet() {
  openSheet(`<h3>Accès à tes photos</h3><div class="help">
    <p>Pour trier toute ta galerie, Tri a besoin de l’accès à <b>toutes les photos</b>.</p>
    <ol><li>Touche le bouton ci-dessous (ou Réglages › <b>Tri</b> › <b>Photos</b>).</li><li>Choisis <b>Accès complet</b>.</li><li>Reviens ici et touche « Analyser toute ma galerie ».</li></ol>
    <p>L’analyse se fait sur ton iPhone : aucune photo n’est envoyée sur Internet.</p></div>
    <button class="btn block" data-nsettings>Ouvrir les réglages</button><button class="btn ghost block" style="margin-top:8px" data-close>Plus tard</button>`);
}

function nativeHelp() {
  openSheet(`<h3>Comment ça marche ?</h3><div class="help">
    <p>Trie au swipe : ce que tu jettes arrive dans la <b>Corbeille</b> de Tri. Rien n’est supprimé tant que tu n’as pas touché <b>Supprimer de Photos</b>.</p>
    <p>À ce moment-là, l’iPhone te demande une seule confirmation pour tout le lot. Les photos partent dans l’album <b>Supprimés récemment</b> de Photos, où tu as <b>30 jours</b> pour les récupérer. Pour libérer la place tout de suite, vide cet album.</p>
    <p>Les favoris de Tri sont aussi marqués d’un cœur dans Photos, et tu peux créer tes albums Tri dans Photos depuis Réglages › Exporter.</p></div>
    <button class="btn block" style="margin-top:10px" data-close>Compris</button>`);
}

async function nativeDelete() {
  const list = trashList(), ph = list.filter(p => isPh(p.id));
  if (!ph.length) { show('guided'); return; }   // photos importées à l'ancienne : suppression guidée
  confirmSheet('Supprimer de Photos ?',plural(ph.length,'élément')+' vers « Supprimés récemment ».','Supprimer',()=>deleteConfirmed(ph));
}
async function deleteConfirmed(ph){
  const btn = $('#btnGuided'); btn.disabled = true;
  try {
    const r = await native('photos.delete', { ids: ph.map(p => p.id.slice(3)) });
    if (r && r.deleted) {
      const size = ph.reduce((t, p) => t + (p.size || 0), 0);
      await removePhotos(ph.map(p => p.id), true);
      stats.freed = (stats.freed || 0) + size; saveStats();
      renderTrash(); try { confetti(); } catch (e) {}
      toast(`${plural(ph.length, 'photo supprimée', 'photos supprimées')}${size ? ' (' + fmtSize(size) + ')' : ''}. 30 jours pour changer d’avis dans « Supprimés récemment ».`, { ms: 6500 });
    } else toast('Suppression annulée');
  } catch (e) { toast(e.message || 'Suppression impossible'); }
  finally { btn.disabled = !trashList().length; }
}

function nativeExportSheet() {
  const favs = [...P.values()].filter(p => p.fav && isPh(p.id));
  const al = albums.map(a => ({ name: `${a.emoji ? a.emoji + ' ' : ''}${a.name}`, ids: [...P.values()].filter(p => isPh(p.id) && p.albums.includes(a.id) && p.status !== 'trash').map(p => p.id.slice(3)) })).filter(a => a.ids.length);
  openSheet(`<h3>Exporter et sauvegarder</h3>
    <div class="card" style="padding:0 14px">
      <button class="opt" data-ex="albums"><span class="grow">Créer mes albums dans Photos<small>${plural(al.length, 'album')} · aucune copie, les photos restent à leur place</small></span>${IC.chev}</button>
      <button class="opt" data-ex="favs"><span class="grow">Marquer mes favoris dans Photos<small>${plural(favs.length, 'photo')} · avec le cœur de l’appli Photos</small></span>${IC.chev}</button>
      <button class="opt" data-ex="csv"><span class="grow">Liste de suppression (CSV)</span>${IC.chev}</button>
    </div>
    <div class="section-title"><span>Sauvegarde de mes choix</span></div>
    <div class="card" style="padding:0 14px">
      <button class="opt" data-ex="save"><span class="grow">Exporter une sauvegarde<small>Décisions + albums, sans les photos (fichier léger)</small></span>${IC.chev}</button>
      <button class="opt" data-ex="restore"><span class="grow">Restaurer une sauvegarde</span>${IC.chev}</button>
    </div>`);
  $('#sheet').onclick = async e => {
    const b = e.target.closest('[data-ex]'); if (!b) return;
    const k = b.dataset.ex;
    if (k === 'albums') { if (!al.length) { toast('Aucun album avec des photos'); return; } try { const r = await native('photos.albums', { albums: al }); closeSheet(); toast(`${plural(r.count || al.length, 'album créé ou mis à jour', 'albums créés ou mis à jour')} dans Photos`); } catch (er) { toast(er.message); } }
    if (k === 'favs') { if (!favs.length) { toast('Aucun favori'); return; } try { await native('photos.favorite', { ids: favs.map(p => p.id.slice(3)), fav: true }); closeSheet(); toast('Favoris marqués dans Photos'); } catch (er) { toast(er.message); } }
    if (k === 'csv') { closeSheet(); $('#btnCsv').click(); }
    if (k === 'save') exportSession();
    if (k === 'restore') { closeSheet(); $('#jsonInput').click(); }
  };
}

/* =========================================================
   Entrées fichiers + glisser-déposer
   ========================================================= */
const fi = $('#fileInput'), fo = $('#folderInput');
function waitingPicker() {
  fi._armed = false; $('#videoInput')._armed = false;
  if (!importing) { $('#progressCard').classList.add('hidden'); renderHome(); }
}
function showPreparing() {
  if (importing) return;
  show('home');
  $('#importCard').classList.add('hidden'); $('#homeContent').classList.add('hidden');
  $('#progressCard').classList.remove('hidden');
  $('#progText').textContent = 'L’iPhone prépare tes photos…';
  $('#progCount').textContent = '';
  $('#progBar').style.width = '0';
}
[fi, $('#videoInput')].forEach(inp => {
  inp.addEventListener('click', () => { inp._armed = true; });
  inp.addEventListener('cancel', () => { inp._armed = false; waitingPicker(); });
  inp.addEventListener('change', () => { inp._armed = false; const l = [...inp.files]; inp.value = ''; if (l.length) importFiles(l); else waitingPicker(); });
});
// Quand on revient du sélecteur, iOS peut mettre longtemps avant l'événement « change » : on affiche un message d'attente.
window.addEventListener('focus', () => { if ((fi._armed || $('#videoInput')._armed) && !importing) showPreparing(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && (fi._armed || $('#videoInput')._armed) && !importing) showPreparing(); });
fo.addEventListener('change', () => { const l = [...fo.files]; fo.value = ''; if (l.length) importFiles(l); });
const drop = $('#drop');
['dragenter', 'dragover'].forEach(ev => document.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(ev => document.addEventListener(ev, e => { e.preventDefault(); if (ev === 'drop' || !e.relatedTarget) drop.classList.remove('over'); }));
document.addEventListener('drop', async e => {
  const entries = [...(e.dataTransfer.items || [])].map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
  if (!entries.length) { importFiles(e.dataTransfer.files); return; }
  const out = [];
  const walk = en => new Promise(res => {
    if (en.isFile) en.file(f => { out.push(f); res(); }, () => res());
    else if (en.isDirectory) { const r = en.createReader(), acc = []; const rd = () => r.readEntries(async es => { if (!es.length) { for (const x of acc) await walk(x); res(); } else { acc.push(...es); rd(); } }, () => res()); rd(); }
    else res();
  });
  for (const en of entries) await walk(en);
  importFiles(out);
});

/* =========================================================
   Démarrage
   ========================================================= */
async function init() {
  try {
    await DB.open();
    const [ph,al,kv]=await Promise.all([DB.all('photos'),DB.all('albums'),DB.settings()]);
    // iOS thumbnails are requested by the visible cells, never preloaded in bulk.
    const bl=NATIVE?[]:await DB.all('blobs');
    if(NATIVE){
      const imported=ph.filter(p=>!isPh(p.id));
      for(let i=0;i<imported.length;i+=40){
        const page=await Promise.all(imported.slice(i,i+40).map(p=>DB.get('blobs',p.id)));
        bl.push(...page.filter(Boolean));
      }
    }
    const kvm = Object.fromEntries(kv.map(x => [x.k, x.v]));
    Object.assign(S, kvm.settings || {});
    stats = kvm.stats || stats; pending = kvm.pending || {};
    albums = al.sort((a, b) => a.created - b.created);
    ph.forEach(r => { if (r.q == null) r.q = quality(r); addRecord(r); if(NATIVE&&isPh(r.id))thumbs.set(r.id,phUrl("thumb",r.id,THUMB)); });
    for(const entry of kv) if(entry.k.startsWith('space-transfer-')) await spTransfer(entry.k.slice(15),entry.v);
    bl.forEach(b => { if (!P.has(b.id)) return; if (b.thumb) thumbs.set(b.id, URL.createObjectURL(b.thumb)); if (b.orig) origs.set(b.id, b.orig); });
  } catch (e) {
    toast('Stockage local indisponible : tes choix ne seront pas gardés après fermeture', { ms: 5000 });
  }
  applyTheme();
  matchMedia('(prefers-color-scheme: dark)').addEventListener && matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  if (NATIVE) setupNative();
  rebuild(); renderAlbumBar(); renderAll();
  if (!S.onboarded) welcomeTour(TRI_TOUR()); else { try { localStorage.setItem('tour.tri1', '1'); } catch (e) {} }
  if (NATIVE && P.size && Date.now() - (S.nLastScan || 0) > 6 * 3600e3) setTimeout(() => importNative({ quiet: true }), 1200);
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || /^(localhost|127\.0\.0\.1)$/.test(location.hostname))) navigator.serviceWorker.register('sw.js').catch(() => {});
}
init();
})();
