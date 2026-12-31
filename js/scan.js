// Lecture d'une photo ou d'une capture de l'écran Trackman Range.
// Tout se passe dans le téléphone : aucune image n'est envoyée.
import { GLYPH_W, GLYPH_H, LABEL_W, LABEL_H, GLYPHS, LABELS } from './scan-templates.js';

const CARD_W = 336, CARD_H = 320; // case Trackman redressée
const SIDED = new Set(['dir', 'side']);

function decode({ r, d, k }) {
  const bin = atob(d);
  const v = new Float32Array(bin.length);
  for (let i = 0; i < v.length; i++) v[i] = bin.charCodeAt(i);
  return { ratio: r, key: k, vec: normalize(v) };
}

function normalize(v) {
  let m = 0;
  for (const x of v) m += x;
  m /= v.length;
  let s = 0;
  const out = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) { out[i] = v[i] - m; s += out[i] * out[i]; }
  s = Math.sqrt(s) || 1;
  for (let i = 0; i < v.length; i++) out[i] /= s;
  return out;
}

const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const glyphTpl = Object.entries(GLYPHS).map(([ch, t]) => ({ ch, ...decode(t) }));
const labelTpl = Object.entries(LABELS).map(([name, t]) => {
  const d = decode(t);
  // Le même titre de plus en plus flou
  const levels = [d.vec];
  let v = d.vec;
  for (let i = 1; i <= 6; i++) { v = soften(v, LABEL_W, LABEL_H); if (i === 1 || i === 3 || i === 6) levels.push(normalize(v)); }
  return { name, ...d, levels };
});

// Léger flou, pour comparer les titres d'une photo floue
function soften(v, w, h) {
  const out = new Float32Array(v.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, c = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      if (x + i < 0 || x + i >= w || y + j < 0 || y + j >= h) continue;
      const k = (i ? 1 : 2) * (j ? 1 : 2);
      s += v[(y + j) * w + x + i] * k; c += k;
    }
    out[y * w + x] = s / c;
  }
  return out;
}

function otsu(values) {
  const h = new Uint32Array(256);
  for (const v of values) h[v | 0]++;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * h[i];
  let wB = 0, sB = 0, best = -1, lo = 0, hi = 0;
  for (let t = 0; t < 256; t++) {
    wB += h[t];
    if (!wB) continue;
    const wF = values.length - wB;
    if (!wF) break;
    sB += t * h[t];
    const between = wB * wF * (sB / wB - (sum - sB) / wF) ** 2;
    if (between > best * 1.000001) { best = between; lo = hi = t; } else if (between >= best * 0.999999) hi = t;
  }
  return (lo + hi) / 2;
}

// ---------- 1. Trouver les cases blanches ----------
function findCards(gray, W, H) {
  const step = Math.max(1, Math.max(W, H) / 640);
  const w = Math.floor(W / step), h = Math.floor(H / step);
  const small = new Uint8Array(w * h);
  const n = Math.max(1, Math.round(step));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0, c = 0;
      const y0 = Math.floor(y * step), x0 = Math.floor(x * step);
      for (let j = y0; j < Math.min(H, y0 + n); j++) for (let i = x0; i < Math.min(W, x0 + n); i++) { s += gray[j * W + i]; c++; }
      small[y * w + x] = s / c;
    }
  }
  // Comparaison à la luminosité du voisinage + plusieurs seuils globaux : reflets et ombres varient d'une photo à l'autre
  const found = [];
  const label = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  for (let thr = 90; thr <= 245; thr += 8) {
    label.fill(0);
    let id = 0;
    for (let p0 = 0; p0 < w * h; p0++) {
      if (label[p0] || small[p0] < thr) continue;
      id++;
      let sp = 0, area = 0;
      let tl = Infinity, br = -Infinity, tr = -Infinity, bl = Infinity;
      const q = [0, 0, 0, 0];
      let edge = false;
      stack[sp++] = p0; label[p0] = id;
      while (sp) {
        const p = stack[--sp], x = p % w, y = (p / w) | 0;
        area++;
        if (!x || !y || x === w - 1 || y === h - 1) edge = true;
        if (x + y < tl) { tl = x + y; q[0] = p; }
        if (x - y > tr) { tr = x - y; q[1] = p; }
        if (x + y > br) { br = x + y; q[2] = p; }
        if (x - y < bl) { bl = x - y; q[3] = p; }
        if (x && !label[p - 1] && small[p - 1] >= thr) { label[p - 1] = id; stack[sp++] = p - 1; }
        if (x < w - 1 && !label[p + 1] && small[p + 1] >= thr) { label[p + 1] = id; stack[sp++] = p + 1; }
        if (y && !label[p - w] && small[p - w] >= thr) { label[p - w] = id; stack[sp++] = p - w; }
        if (y < h - 1 && !label[p + w] && small[p + w] >= thr) { label[p + w] = id; stack[sp++] = p + w; }
      }
      if (area < w * h * 0.004 || edge) continue;
      const c = q.map(p => ({ x: p % w, y: (p / w) | 0 }));
      const len = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
      const top = len(c[0], c[1]), right = len(c[1], c[2]), bottom = len(c[2], c[3]), left = len(c[3], c[0]);
      const quad = Math.abs(c.reduce((s, a, i) => { const b = c[(i + 1) % 4]; return s + a.x * b.y - b.x * a.y; }, 0)) / 2;
      const ratio = (top + bottom) / (left + right);
      if (Math.min(top, right, bottom, left) < 22 || ratio < 0.65 || ratio > 1.65) continue;
      if (Math.max(top, bottom) / Math.min(top, bottom) > 1.35 || Math.max(left, right) / Math.min(left, right) > 1.35) continue;
      const fill = area / quad;
      if (fill < 0.62 || fill > 1.12) continue;
      found.push({
        quad: c.map(p => ({ x: (p.x + 0.5) * step, y: (p.y + 0.5) * step })),
        cx: c.reduce((s, p) => s + p.x, 0) / 4 * step, cy: c.reduce((s, p) => s + p.y, 0) / 4 * step,
        size: Math.sqrt(quad) * step
      });
    }
  }
  return found;
}

// ---------- 2. Redresser une case (perspective) ----------
function warp(gray, W, H, q, grow) {
  // Les coins arrondis rapprochent les extrêmes du centre : on élargit un peu
  const cx = q.reduce((s, p) => s + p.x, 0) / 4, cy = q.reduce((s, p) => s + p.y, 0) / 4;
  const [a, b, c, d] = q.map(p => ({ x: cx + (p.x - cx) * grow, y: cy + (p.y - cy) * grow }));
  const sx = a.x - b.x + c.x - d.x, sy = a.y - b.y + c.y - d.y;
  const dx1 = b.x - c.x, dx2 = d.x - c.x, dy1 = b.y - c.y, dy2 = d.y - c.y;
  const det = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (sx * dy2 - dx2 * sy) / det, h = (dx1 * sy - sx * dy1) / det;
  const m = [b.x - a.x + g * b.x, d.x - a.x + h * d.x, a.x, b.y - a.y + g * b.y, d.y - a.y + h * d.y, a.y];
  const out = new Float32Array(CARD_W * CARD_H);
  for (let y = 0; y < CARD_H; y++) {
    const v = (y + 0.5) / CARD_H;
    for (let x = 0; x < CARD_W; x++) {
      const u = (x + 0.5) / CARD_W;
      const z = g * u + h * v + 1;
      const X = Math.min(W - 1.001, Math.max(0, (m[0] * u + m[1] * v + m[2]) / z - 0.5));
      const Y = Math.min(H - 1.001, Math.max(0, (m[3] * u + m[4] * v + m[5]) / z - 0.5));
      const i = X | 0, j = Y | 0, fx = X - i, fy = Y - j, p = j * W + i;
      out[y * CARD_W + x] = (gray[p] * (1 - fx) + gray[p + 1] * fx) * (1 - fy) + (gray[p + W] * (1 - fx) + gray[p + W + 1] * fx) * fy;
    }
  }
  return out;
}

// Encre (0 = fond, 255 = trait) d'une zone, en corrigeant l'éclairage
function inkZone(card, x0, y0, x1, y1) {
  const w = x1 - x0, h = y1 - y0;
  const v = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) v[y * w + x] = card[(y + y0) * CARD_W + x + x0];
  // Fond estimé par bandes verticales (reflets progressifs)
  const bands = 6, bg = [];
  for (let b = 0; b < bands; b++) {
    const s = [];
    for (let y = 0; y < h; y += 2) for (let x = Math.floor(b * w / bands); x < (b + 1) * w / bands; x += 2) s.push(v[y * w + x]);
    s.sort((p, q) => p - q);
    bg.push(s[Math.floor(s.length * 0.9)]);
  }
  let lo = 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const t = Math.min(bands - 1, Math.max(0, (x / w) * bands - 0.5)), i = Math.min(bands - 2, t | 0);
    const back = bg[i] + (bg[i + 1] - bg[i]) * (t - i);
    v[y * w + x] = Math.min(1, v[y * w + x] / Math.max(1, back)) * 255;
    if (v[y * w + x] < lo) lo = v[y * w + x];
  }
  const range = 255 - lo;
  if (range < 40) return null; // zone vide
  for (let i = 0; i < v.length; i++) v[i] = Math.max(0, Math.min(255, (255 - v[i]) / range * 255));
  return { v, w, h, thr: otsu(v) };
}

function resample({ v, w }, bx, W, H) {
  const out = new Float32Array(W * H);
  const sx = (bx.x1 - bx.x0) / W, sy = (bx.y1 - bx.y0) / H;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let s = 0, c = 0;
    const ya = bx.y0 + y * sy, yb = ya + sy, xa = bx.x0 + x * sx, xb = xa + sx;
    for (let j = Math.floor(ya); j < yb; j++) {
      const wy = Math.min(j + 1, yb) - Math.max(j, ya);
      for (let i = Math.floor(xa); i < xb; i++) {
        const k = wy * (Math.min(i + 1, xb) - Math.max(i, xa));
        if (i >= 0 && i < w && j >= 0) { s += (v[j * w + i] || 0) * k; }
        c += k;
      }
    }
    out[y * W + x] = s / (c || 1);
  }
  return out;
}

function components({ v, w, h, thr }) {
  const seen = new Uint8Array(w * h), list = [];
  for (let p0 = 0; p0 < w * h; p0++) {
    if (seen[p0] || v[p0] < thr) continue;
    const st = [p0]; seen[p0] = 1;
    const b = { x0: w, y0: h, x1: 0, y1: 0, area: 0 };
    while (st.length) {
      const p = st.pop(), x = p % w, y = (p / w) | 0;
      b.area++;
      if (x < b.x0) b.x0 = x; if (x + 1 > b.x1) b.x1 = x + 1;
      if (y < b.y0) b.y0 = y; if (y + 1 > b.y1) b.y1 = y + 1;
      for (const [q, ok] of [[p - 1, x > 0], [p + 1, x < w - 1], [p - w, y > 0], [p + w, y < h - 1]]) {
        if (ok && !seen[q] && v[q] >= thr) { seen[q] = 1; st.push(q); }
      }
    }
    list.push(b);
  }
  return list;
}

// ---------- 3. Titre de la case ----------
function readLabel(card) {
  const z = inkZone(card, 8, 3, CARD_W - 8, 47);
  if (!z) return null;
  const parts = components(z).filter(b => b.area > 6 && b.y1 - b.y0 > 3 && !(b.y0 === 0 && b.y1 < 8) && b.y1 < z.h);
  const tall = parts.filter(b => b.y1 - b.y0 > 14 && b.y1 - b.y0 < 40);
  if (!tall.length) return null;
  const mid = tall.map(b => b.y1 - b.y0).sort((a, b) => a - b)[tall.length >> 1];
  const line = tall.filter(b => Math.abs(b.y1 - b.y0 - mid) < mid * 0.35);
  const med = k => line.map(b => b[k]).sort((a, b) => a - b)[line.length >> 1];
  const box = { x0: Math.min(...line.map(b => b.x0)), x1: Math.max(...line.map(b => b.x1)), y0: med('y0'), y1: med('y1') };
  if (box.x1 - box.x0 < 30) return null;
  // Le flou agrandit le contour du texte : on essaie plusieurs cadrages
  const tries = [0, 1.5, 3, 4.5].map(k => {
    const bx = { x0: box.x0 + k, x1: box.x1 - k, y0: box.y0 + k, y1: box.y1 - k };
    return { vec: normalize(resample(z, bx, LABEL_W, LABEL_H)), ratio: (bx.x1 - bx.x0) / (bx.y1 - bx.y0) };
  });
  const scores = labelTpl.map(t => {
    let s = -1;
    for (const a of tries) {
      const pen = 0.6 * Math.abs(Math.log(a.ratio / t.ratio));
      for (const l of t.levels) s = Math.max(s, dot(a.vec, l) - pen);
    }
    return { key: t.key, name: t.name, s };
  }).sort((a, b) => b.s - a.s);
  const other = scores.find(s => s.key !== scores[0].key);
  return { ...scores[0], margin: scores[0].s - other.s };
}

// ---------- 4. Valeur de la case ----------
function readValue(card, key) {
  const z = inkZone(card, 14, 78, CARD_W - 14, 258);
  if (!z) return null;
  const all = components(z).filter(b => b.area > 30);
  const H = Math.max(0, ...all.map(b => b.y1 - b.y0));
  if (H < 60 || H > 150) return null;
  const digits = [], commas = [];
  const bigs = all.filter(b => b.y1 - b.y0 > H * 0.72);
  const base = bigs.map(b => b.y1).sort((a, b) => a - b)[bigs.length >> 1];
  for (const b of all) {
    const bh = b.y1 - b.y0;
    if (bh > H * 0.72) digits.push(b);
    else if (bh > H * 0.12 && bh < H * 0.45 && b.y0 > base - H * 0.3 && b.y1 > base - 4) commas.push(b);
  }
  // Chiffres collés par le flou : couper au creux d'encre
  const cut = [];
  for (const b of digits) {
    const bh = b.y1 - b.y0, count = Math.round((b.x1 - b.x0) / (bh * 0.52));
    if ((b.x1 - b.x0) / bh < 0.75 || count < 2) { cut.push(b); continue; }
    let from = b.x0;
    for (let k = 1; k < count; k++) {
      const guess = b.x0 + (b.x1 - b.x0) * k / count;
      let bx = guess, bs = Infinity;
      for (let x = Math.round(guess - bh * 0.13); x <= guess + bh * 0.13; x++) {
        let s = 0;
        for (let y = b.y0; y < b.y1; y++) s += z.v[y * z.w + x];
        if (s < bs) { bs = s; bx = x; }
      }
      cut.push({ ...b, x0: from, x1: bx }); from = bx;
    }
    cut.push({ ...b, x0: from });
  }
  if (!cut.length || cut.length > 5 || commas.length > 1) return null;
  const items = [...cut.map(b => ({ b })), ...commas.map(b => ({ b, comma: true }))].sort((p, q) => p.b.x0 - q.b.x0);
  const commaAt = items.findIndex(i => i.comma);
  let text = '', conf = 1;
  items.forEach((it, i) => {
    if (it.comma) { text += ','; return; }
    const last = i === items.length - 1;
    // Une décimale au plus : un caractère de plus est forcément la lettre G ou D
    const mustLetter = commaAt >= 0 && i === commaAt + 2;
    const mayLetter = SIDED.has(key) && last && i > 0 && !(commaAt >= 0 && i === commaAt + 1);
    const vec = normalize(resample(z, it.b, GLYPH_W, GLYPH_H));
    const ratio = (it.b.x1 - it.b.x0) / (it.b.y1 - it.b.y0);
    const sc = glyphTpl.filter(t => (/[GD]/.test(t.ch) ? mayLetter : !mustLetter))
      .map(t => ({ ch: t.ch, s: dot(vec, t.vec) - 0.35 * Math.abs(Math.log(ratio / t.ratio)) })).sort((a, b) => b.s - a.s);
    if (!sc.length) { conf = 0; return; }
    text += sc[0].ch;
    conf = Math.min(conf, sc[0].s, 0.6 + (sc[0].s - (sc[1]?.s ?? 0)) * 4);
  });
  const ok = SIDED.has(key) ? /^\d{1,3}(,\d)?[GD]?$/ : /^\d{1,3}(,\d)?$/;
  if (!ok.test(text) || conf < 0.62) return null;
  return { text, conf };
}

/** Renvoie { values: {carry:'42', side:'3,6G', ...}, cards: nombre de cases reconnues } */
export function readTrackman({ data, width, height }) {
  const gray = new Float32Array(width * height);
  for (let i = 0; i < gray.length; i++) gray[i] = data[i * 4] * 0.3 + data[i * 4 + 1] * 0.5 + data[i * 4 + 2] * 0.2;
  // Titres orange : le bleu les fait bien ressortir du blanc
  const blue = new Float32Array(width * height);
  for (let i = 0; i < blue.length; i++) blue[i] = data[i * 4 + 2];
  const cards = findCards(gray, width, height);
  // Une même case est trouvée à plusieurs seuils : vote entre les lectures
  const spots = [];
  for (const c of cards) {
    const s = spots.find(p => Math.hypot(p.cx - c.cx, p.cy - c.cy) < c.size * 0.3);
    if (s) s.quads.push(c.quad); else spots.push({ cx: c.cx, cy: c.cy, quads: [c.quad] });
  }
  const best = {};
  let titles = 0;
  for (const s of spots) {
    const votes = {};
    const labels = {};
    const step = Math.max(1, s.quads.length / 6);
    for (let i = 0; i < s.quads.length; i += step) {
      for (const grow of [1.0, 1.02]) {
        const quad = s.quads[Math.floor(i)];
        const label = readLabel(warp(blue, width, height, quad, grow));
        if (!label || label.s < 0.52 || label.margin < 0.12) continue;
        labels[label.key] = (labels[label.key] || 0) + label.s;
        if (!label.key) continue;
        const val = readValue(warp(gray, width, height, quad, grow), label.key);
        const id = `${label.key}|${val ? val.text : ''}`;
        votes[id] = (votes[id] || 0) + (val ? val.conf : 0.3) * label.s;
      }
    }
    const lab = Object.entries(labels).sort((a, b) => b[1] - a[1])[0];
    if (!lab) continue;
    titles++;
    if (!lab[0]) continue;
    const mine = Object.entries(votes).filter(([k]) => k.startsWith(lab[0] + '|')).sort((a, b) => b[1] - a[1]);
    const total = mine.reduce((t, v) => t + v[1], 0);
    const text = mine[0][0].split('|')[1];
    // Lectures contradictoires : mieux vaut laisser la case vide
    if (!text || mine[0][1] < total * 0.6) continue;
    if (!best[lab[0]] || best[lab[0]].w < mine[0][1]) best[lab[0]] = { text, w: mine[0][1] };
  }
  const values = {};
  for (const k of Object.keys(best)) values[k] = best[k].text;
  return { values, cards: titles };
}

// Ouvre une image (photo ou capture) et la lit
export async function scanFile(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, 1800 / Math.max(img.naturalWidth, img.naturalHeight));
    const cvs = document.createElement('canvas');
    cvs.width = Math.round(img.naturalWidth * k);
    cvs.height = Math.round(img.naturalHeight * k);
    const ctx = cvs.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, cvs.width, cvs.height);
    return readTrackman(ctx.getImageData(0, 0, cvs.width, cvs.height));
  } finally {
    URL.revokeObjectURL(url);
  }
}
