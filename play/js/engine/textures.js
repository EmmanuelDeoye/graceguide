// Procedural textures, drawn on canvases: no image files to download, so the game stays light on data.
import * as THREE from 'three';

// Small, fast value noise (deterministic for a seed).
function makeNoise(seed = 1) {
  const p = new Uint8Array(512);
  let s = seed >>> 0 || 1;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const perm = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  for (let i = 0; i < 512; i++) p[i] = perm[i & 255];
  const grad = new Float32Array(256).map(() => rnd() * 2 - 1);
  const fade = t => t * t * (3 - 2 * t);
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const h = (a, b) => grad[p[(p[a & 255] + b) & 511] & 255];
    const u = fade(xf), v = fade(yf);
    const a = h(xi, yi) * (1 - u) + h(xi + 1, yi) * u;
    const b = h(xi, yi + 1) * (1 - u) + h(xi + 1, yi + 1) * u;
    return a * (1 - v) + b * v;
  };
}

function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}

function toTexture(c, repeat = 1, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Polished wood: long grain, rings and pores. Returns { map, roughnessMap, bumpMap }. */
export function wood(size = 1024, { light = '#b07a45', dark = '#5a341a', seed = 7, stretch = 9 } = {}) {
  const n = makeNoise(seed);
  const c = canvas(size), r = canvas(size), b = canvas(size);
  const cx = c.getContext('2d'), rx = r.getContext('2d'), bx = b.getContext('2d');
  const img = cx.createImageData(size, size), rimg = rx.createImageData(size, size), bimg = bx.createImageData(size, size);
  const L = new THREE.Color(light), D = new THREE.Color(dark), col = new THREE.Color();
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size;
    const warp = n(u * 3, v * 3 * stretch / 9) * 0.6 + n(u * 9, v * 2) * 0.15;
    const ring = Math.sin((v * stretch * 6 + warp * 4) * Math.PI) * 0.5 + 0.5;
    const fine = n(u * 120, v * 6) * 0.5 + 0.5;
    const t = Math.min(1, Math.max(0, ring * 0.65 + fine * 0.35));
    col.copy(D).lerp(L, t);
    const i = (y * size + x) * 4;
    img.data[i] = col.r * 255; img.data[i + 1] = col.g * 255; img.data[i + 2] = col.b * 255; img.data[i + 3] = 255;
    const rough = 70 + (1 - t) * 60 + fine * 30;
    rimg.data[i] = rimg.data[i + 1] = rimg.data[i + 2] = rough; rimg.data[i + 3] = 255;
    const bump = t * 200 + fine * 55;
    bimg.data[i] = bimg.data[i + 1] = bimg.data[i + 2] = bump; bimg.data[i + 3] = 255;
  }
  cx.putImageData(img, 0, 0); rx.putImageData(rimg, 0, 0); bx.putImageData(bimg, 0, 0);
  return { map: toTexture(c), roughnessMap: toTexture(r, 1, false), bumpMap: toTexture(b, 1, false) };
}

/** Deep green baize (the felt of a games table). */
export function felt(size = 512, base = '#1f4d3a', seed = 3) {
  const n = makeNoise(seed);
  const c = canvas(size), cx = c.getContext('2d'), img = cx.createImageData(size, size);
  const B = new THREE.Color(base), col = new THREE.Color();
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const f = n(x / 3, y / 3) * 0.5 + n(x / 40, y / 40) * 0.5;
    col.copy(B).offsetHSL(0, 0, f * 0.05);
    const i = (y * size + x) * 4;
    img.data[i] = col.r * 255; img.data[i + 1] = col.g * 255; img.data[i + 2] = col.b * 255; img.data[i + 3] = 255;
  }
  cx.putImageData(img, 0, 0);
  return toTexture(c, 4);
}

/** Aged parchment, for scrolls and the board's map. */
export function parchment(size = 1024, seed = 11) {
  const n = makeNoise(seed);
  const c = canvas(size), cx = c.getContext('2d'), img = cx.createImageData(size, size);
  const A = new THREE.Color('#f1e2bd'), B = new THREE.Color('#c9a66b'), col = new THREE.Color();
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size;
    const edge = Math.min(u, v, 1 - u, 1 - v);
    const f = n(u * 6, v * 6) * 0.5 + n(u * 30, v * 30) * 0.2 + 0.5;
    const t = Math.min(1, Math.max(0, f * 0.5 + (edge < 0.08 ? (0.08 - edge) * 6 : 0)));
    col.copy(A).lerp(B, t);
    const i = (y * size + x) * 4;
    img.data[i] = col.r * 255; img.data[i + 1] = col.g * 255; img.data[i + 2] = col.b * 255; img.data[i + 3] = 255;
  }
  cx.putImageData(img, 0, 0);
  return toTexture(c);
}

const letterCache = new Map();
/** The face of a letter tile: an engraved letter and its points, on an ivory face. */
export function letterFace(letter, points) {
  const key = letter + ':' + points;
  if (letterCache.has(key)) return letterCache.get(key);
  const s = 256, c = canvas(s), x = c.getContext('2d');
  const g = x.createRadialGradient(s * 0.35, s * 0.3, s * 0.1, s * 0.5, s * 0.5, s * 0.75);
  g.addColorStop(0, '#fffaf0'); g.addColorStop(1, '#efe2c4');
  x.fillStyle = g; x.fillRect(0, 0, s, s);
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = `900 ${s * 0.7}px "Playfair Display", Georgia, serif`;
  // Engraving: a light edge below, a dark inked letter on top.
  x.fillStyle = 'rgba(255,255,255,0.95)'; x.fillText(letter, s * 0.5, s * 0.52 + 5);
  x.fillStyle = '#140b03'; x.fillText(letter, s * 0.5, s * 0.52);
  x.lineWidth = 3; x.strokeStyle = '#140b03'; x.strokeText(letter, s * 0.5, s * 0.52);
  if (points != null) {
    x.font = `700 ${s * 0.17}px Inter, Arial, sans-serif`;
    x.fillStyle = '#5b4630'; x.fillText(String(points), s * 0.8, s * 0.82);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  letterCache.set(key, t);
  return t;
}

/** Text on a transparent canvas, for labels painted onto 3D things (board squares, flasks). */
export function label(text, { w = 512, h = 128, color = '#2b1d10', font = '700 64px "Playfair Display", Georgia, serif', bg = null } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d');
  if (bg) { x.fillStyle = bg; x.fillRect(0, 0, w, h); }
  x.fillStyle = color; x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle';
  const lines = String(text).split('\n');
  lines.forEach((l, i) => x.fillText(l, w / 2, h / 2 + (i - (lines.length - 1) / 2) * (h / Math.max(2, lines.length + 0.5))));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
