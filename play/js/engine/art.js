// GracePlay art: hand-made textures (marble, dark marble, parchment, sandstone) painted once at
// start-up, plus drawing helpers for carved marble slabs, gold leaf, scrolls and engraved letters.
// The same textures are handed to the page's CSS, so menus and games look like one world.

// ---------- noise ----------
function valueNoise(seed, period) {
  const N = period;
  const g = new Float32Array(N * N);
  let s = seed >>> 0 || 1;
  for (let i = 0; i < g.length; i++) { s = (s * 1664525 + 1013904223) >>> 0; g[i] = s / 4294967296; }
  const at = (x, y) => g[((y % N + N) % N) * N + ((x % N + N) % N)];
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}
// Tileable fractal noise: each octave doubles the grid and keeps the wrap.
function fbm(seed, base = 4, octaves = 5) {
  const layers = Array.from({ length: octaves }, (_, i) => ({ n: valueNoise(seed + i * 101, base << i), f: base << i, a: 1 / (1 << i) }));
  const norm = layers.reduce((s, l) => s + l.a, 0);
  return (u, v) => { let t = 0; for (const l of layers) t += l.n(u * l.f, v * l.f) * l.a; return t / norm; };
}

const canvas = (w, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const mix = (a, b, t) => a + (b - a) * t;

function paint(size, fn) {
  const c = canvas(size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const [r, g, b] = fn(x / size, y / size);
    const i = (y * size + x) * 4;
    d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function marble(size, { base, vein, vein2, seed, turb = 5.5, freq = 2, sharp = 6 }) {
  const n = fbm(seed, 4, 5), m = fbm(seed + 7, 8, 3);
  return paint(size, (u, v) => {
    const t = n(u, v);
    // Two vein systems: broad soft clouds and thin sharp cracks.
    // Whole-number wave counts keep the texture seamless when it repeats.
    const s1 = Math.sin((u * freq + v * Math.round(freq / 2) + t * turb) * Math.PI * 2);
    const s2 = Math.sin((u * freq * 2 - v * freq + n(v, u) * turb * 1.4) * Math.PI * 2);
    const v1 = Math.pow(1 - Math.abs(s1), sharp) * 0.85;
    const v2 = Math.pow(1 - Math.abs(s2), sharp * 3) * 0.6;
    const cloud = (m(u, v) - 0.5) * 0.18;
    const grain = (Math.random() - 0.5) * 6;
    const out = [0, 1, 2].map(k => {
      let c = base[k] * (1 + cloud);
      c = mix(c, vein[k], v1);
      c = mix(c, (vein2 || vein)[k], v2);
      return Math.max(0, Math.min(255, c + grain));
    });
    return out;
  });
}

function parchment(size, seed) {
  const n = fbm(seed, 4, 5), f = fbm(seed + 3, 32, 2);
  return paint(size, (u, v) => {
    const t = n(u, v), fib = f(u, v * 0.3);
    const blot = Math.max(0, t - 0.55) * 1.6;
    const k = 1 - blot * 0.45 - (fib - 0.5) * 0.08 + (Math.random() - 0.5) * 0.03;
    return [236 * k, 220 * k - blot * 14, 182 * k - blot * 30];
  });
}

function sandstone(size, seed) {
  const n = fbm(seed, 4, 5), l = fbm(seed + 9, 2, 3);
  return paint(size, (u, v) => {
    const t = n(u, v);
    const band = Math.sin((v * 6 + l(u, v) * 3) * Math.PI * 2) * 0.05;
    const k = 0.86 + t * 0.22 + band + (Math.random() - 0.5) * 0.06;
    return [214 * k, 176 * k, 128 * k];
  });
}

// ---------- the textures ----------
export const TEX = {};
let painted = false;
export function paintTextures(quality = 'medium') {
  if (painted) return TEX;
  painted = true;
  const S = quality === 'low' ? 192 : quality === 'high' ? 384 : 288;
  TEX.marble = marble(S, { base: [238, 234, 226], vein: [150, 146, 142], vein2: [176, 150, 98], seed: 11 });
  TEX.nero = marble(S, { base: [34, 31, 30], vein: [182, 148, 82], vein2: [226, 220, 210], seed: 23, turb: 6.5, sharp: 9 });
  TEX.verde = marble(S, { base: [36, 74, 60], vein: [196, 214, 200], vein2: [20, 40, 32], seed: 37, turb: 7, sharp: 7 });
  TEX.rosso = marble(S, { base: [128, 46, 40], vein: [226, 200, 186], vein2: [80, 24, 22], seed: 51, turb: 6, sharp: 8 });
  TEX.parchment = parchment(S, 5);
  TEX.sand = sandstone(S, 9);
  // Hand the same textures to the page's CSS.
  const root = document.documentElement.style;
  for (const k of ['marble', 'nero', 'verde', 'rosso', 'parchment', 'sand']) root.setProperty(`--tex-${k}`, `url(${TEX[k].toDataURL('image/jpeg', 0.86)})`);
  return TEX;
}

const patterns = new WeakMap();
export function pattern(ctx, name) {
  let m = patterns.get(ctx);
  if (!m) { m = {}; patterns.set(ctx, m); }
  return m[name] || (m[name] = ctx.createPattern(TEX[name], 'repeat'));
}

// ---------- drawing helpers ----------
export function rr(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function gold(ctx, x0, y0, x1, y1) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, '#fff3c4'); g.addColorStop(0.22, '#e6c068'); g.addColorStop(0.5, '#a9782a');
  g.addColorStop(0.72, '#e8c770'); g.addColorStop(1, '#7a5216');
  return g;
}

/** A carved slab of marble with a bevel and an optional gold inlay. */
export function slab(ctx, x, y, w, h, { tex = 'marble', r = 14, inlay = true, depth = 6, shadow = true } = {}) {
  ctx.save();
  if (shadow) { ctx.fillStyle = 'rgba(0,0,0,0.28)'; rr(ctx, x + 2, y + depth + 2, w, h, r); ctx.fill(); }
  // Side (the slab's thickness)
  const side = ctx.createLinearGradient(0, y + h - r, 0, y + h + depth);
  side.addColorStop(0, tex === 'marble' ? '#b9b2a6' : '#0c0b0a'); side.addColorStop(1, tex === 'marble' ? '#8d867b' : '#000');
  ctx.fillStyle = side; rr(ctx, x, y + depth, w, h, r); ctx.fill();
  // Face
  ctx.fillStyle = pattern(ctx, tex); rr(ctx, x, y, w, h, r); ctx.fill();
  // Polished light: a soft sheen from the top left
  const sheen = ctx.createLinearGradient(x, y, x + w * 0.6, y + h);
  sheen.addColorStop(0, 'rgba(255,255,255,0.35)'); sheen.addColorStop(0.45, 'rgba(255,255,255,0.04)'); sheen.addColorStop(1, 'rgba(0,0,0,0.18)');
  ctx.fillStyle = sheen; rr(ctx, x, y, w, h, r); ctx.fill();
  // Bevel lines
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(255,255,255,0.6)'; rr(ctx, x + 1, y + 1, w - 2, h - 2, r); ctx.stroke();
  if (inlay) { ctx.lineWidth = 2.2; ctx.strokeStyle = gold(ctx, x, y, x + w, y + h); rr(ctx, x + 6, y + 6, w - 12, h - 12, Math.max(2, r - 5)); ctx.stroke(); }
  ctx.restore();
}

/** An unrolled parchment scroll with wooden rollers left and right (or top and bottom). */
export function scroll(ctx, x, y, w, h, { vertical = false } = {}) {
  ctx.save();
  const R = vertical ? Math.min(14, w * 0.06) : Math.min(14, h * 0.18);
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(x + 4, y + 6, w, h);
  ctx.fillStyle = pattern(ctx, 'parchment'); ctx.fillRect(x, y, w, h);
  // Edges darkened by age
  const edge = vertical ? ctx.createLinearGradient(x, 0, x + w, 0) : ctx.createLinearGradient(0, y, 0, y + h);
  edge.addColorStop(0, 'rgba(120,80,30,0.35)'); edge.addColorStop(0.12, 'rgba(120,80,30,0)'); edge.addColorStop(0.88, 'rgba(120,80,30,0)'); edge.addColorStop(1, 'rgba(120,80,30,0.35)');
  ctx.fillStyle = edge; ctx.fillRect(x, y, w, h);
  const roller = (cx, cy, len) => {
    const g = vertical ? ctx.createLinearGradient(0, cy - R, 0, cy + R) : ctx.createLinearGradient(cx - R, 0, cx + R, 0);
    g.addColorStop(0, '#3b2210'); g.addColorStop(0.35, '#b07a43'); g.addColorStop(0.55, '#e3b47a'); g.addColorStop(1, '#3a1f0c');
    ctx.fillStyle = g;
    if (vertical) { rr(ctx, cx - 4, cy - R, len + 8, R * 2, R); ctx.fill(); ctx.fillStyle = gold(ctx, 0, cy - R, 0, cy + R); ctx.fillRect(cx - 10, cy - R * 0.7, 8, R * 1.4); ctx.fillRect(cx + len + 2, cy - R * 0.7, 8, R * 1.4); }
    else { rr(ctx, cx - R, cy - 4, R * 2, len + 8, R); ctx.fill(); ctx.fillStyle = gold(ctx, cx - R, 0, cx + R, 0); ctx.fillRect(cx - R * 0.7, cy - 10, R * 1.4, 8); ctx.fillRect(cx - R * 0.7, cy + len + 2, R * 1.4, 8); }
  };
  if (vertical) { roller(x, y, w); roller(x, y + h, w); } else { roller(x, y, h); roller(x + w, y, h); }
  ctx.restore();
}

/** Gold-leaf lettering (or carved letters with carved: true). */
export function letters(ctx, text, x, y, size, { font = 'Cinzel', weight = 900, align = 'center', carved = false, color, maxWidth, glow = false } = {}) {
  ctx.save();
  ctx.font = `${weight} ${size}px "${font}", serif`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  if (maxWidth) { const m = ctx.measureText(text).width; if (m > maxWidth) { ctx.font = `${weight} ${Math.floor(size * maxWidth / m)}px "${font}", serif`; } }
  if (carved) {
    ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.fillText(text, x, y + 1.2);
    ctx.fillStyle = color || 'rgba(60,48,36,0.85)'; ctx.fillText(text, x, y);
  } else {
    if (glow) { ctx.shadowColor = 'rgba(255,214,120,0.8)'; ctx.shadowBlur = size * 0.5; }
    ctx.fillStyle = 'rgba(40,22,6,0.75)'; ctx.fillText(text, x + size * 0.03, y + size * 0.06);
    ctx.shadowBlur = 0;
    ctx.fillStyle = color || gold(ctx, x, y - size / 2, x, y + size / 2); ctx.fillText(text, x, y);
  }
  ctx.restore();
}

export function vignette(ctx, W, H, strength = 0.55) {
  const g = ctx.createRadialGradient(W / 2, H * 0.45, Math.min(W, H) * 0.25, W / 2, H / 2, Math.max(W, H) * 0.75);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${strength})`);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
}

/** Wrap text into lines that fit a width. */
export function wrap(ctx, text, maxW) {
  const words = text.split(' '); const lines = []; let line = '';
  for (const w of words) { const t = line ? line + ' ' + w : w; if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t; }
  if (line) lines.push(line);
  return lines;
}

/** An emoji or glyph drawn once into a small canvas and reused (fast on every phone). */
const glyphs = new Map();
export function glyph(ch, size) {
  const key = ch + '|' + size;
  let c = glyphs.get(key);
  if (!c) {
    c = canvas(Math.ceil(size * 1.3));
    const x = c.getContext('2d');
    x.font = `${size}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(ch, c.width / 2, c.height / 2 + size * 0.06);
    glyphs.set(key, c);
  }
  return c;
}
