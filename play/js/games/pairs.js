// Two by Two — the animals crowd the hillside below the ark while the rain rises. Tap two of the
// same kind and they walk up the ramp together. Quick pairs make combos and push the water back;
// if the flood reaches the top of the herd, the door of the ark is shut.
import { runGame } from './shell.js';
import { pattern, rr, vignette, gold, glyph } from '../engine/art.js';

const ANIMALS = ['🦁', '🐘', '🦒', '🐑', '🐫', '🐻', '🦓', '🐊', '🦌', '🐒', '🐄', '🐎', '🐢', '🦊', '🐇', '🦔', '🐓', '🕊️'];
const COLS = 5, ROWS = 6;
const VERSES = [
  ['Genesis 7:9', 'There went in two and two unto Noah into the ark, the male and the female, as God had commanded Noah.'],
  ['Genesis 9:13', 'I do set my bow in the cloud, and it shall be for a token of a covenant between me and the earth.'],
  ['Genesis 6:22', 'Thus did Noah; according to all that God commanded him, so did he.'],
  ['Hebrews 11:7', 'By faith Noah, being warned of God of things not seen as yet, moved with fear, prepared an ark.'],
];

const def = {
  id: 'pairs', title: 'Two by Two', duration: 120,
  howTo: ['Tap two animals of the same kind to send them into the ark.', 'Quick pairs build a combo and push the flood back.', 'If the water reaches the top of the herd, the ark is shut.'],
  init(g) {
    g.verse = VERSES[Math.floor(g.rnd() * VERSES.length)];
    g.kinds = 6;
    g.grid = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) g.grid.push(newCell(g, c, r, 0));
    ensurePair(g);
    g.sel = null; g.combo = 0; g.lastPair = -9; g.pairs = 0;
    g.water = 0; // 0..1 of the herd covered
    g.walkers = []; g.drops = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), s: 0.6 + Math.random() }));
    layout(g);
    hud(g);
  },
  resize: layout,
  update(g, dt) {
    // The rain rises faster as time goes on
    g.water = Math.min(1, g.water + dt * (0.012 + g.t * 0.00018));
    if (g.water >= 1) { g.endMsg = 'The flood rose over the herd'; return g.over('flood'); }
    for (const cell of g.grid) { cell.y += (cell.r - cell.y) * Math.min(1, dt * 12); cell.pop = Math.max(0, cell.pop - dt * 3); cell.shake = Math.max(0, cell.shake - dt * 3); }
    for (const w of g.walkers) w.k += dt * 0.9;
    g.walkers = g.walkers.filter(w => w.k < 1);
    for (const d of g.drops) { d.y += dt * 1.4 * d.s; if (d.y > 1) { d.y = 0; d.x = Math.random(); } }
    if (g.t > 30 && g.kinds < 7) { g.kinds = 7; }
    if (g.t > 60 && g.kinds < 8) { g.kinds = 8; }
  },
  draw,
  down(g, p) {
    const cell = cellAt(g, p.x, p.y);
    if (!cell || cell.gone) return;
    if (!g.sel) { g.sel = cell; cell.pop = 1; g.sfx.click(); return; }
    if (g.sel === cell) { g.sel = null; return; }
    if (g.sel.kind === cell.kind) pair(g, g.sel, cell);
    else { cell.shake = 1; g.sel.shake = 1; g.sel = null; g.combo = 0; g.water = Math.min(1, g.water + 0.03); g.sfx.bad(); }
  },
};

function newCell(g, c, r, fromY) { return { c, r, y: fromY ?? r, kind: Math.floor(g.rnd() * g.kinds), pop: 0, shake: 0 }; }

function layout(g) {
  g.cell = Math.min((g.W - 24) / COLS, (g.H * 0.56) / ROWS);
  g.gx = (g.W - g.cell * COLS) / 2;
  g.gy = g.H - g.cell * ROWS - 18;
  g.arkY = g.gy - 20;
}
function cellAt(g, x, y) {
  const c = Math.floor((x - g.gx) / g.cell), r = Math.floor((y - g.gy) / g.cell);
  if (c < 0 || c >= COLS || r < 0 || r >= ROWS) return null;
  return g.grid.find(o => o.c === c && o.r === r);
}

function pair(g, a, b) {
  g.sel = null;
  const quick = g.t - g.lastPair < 2.2;
  g.combo = quick ? g.combo + 1 : 1;
  g.lastPair = g.t;
  g.pairs++;
  const pts = 20 * g.combo;
  const cx = (pos(g, a).x + pos(g, b).x) / 2, cy = (pos(g, a).y + pos(g, b).y) / 2;
  g.add(pts, cx, cy);
  if (g.combo > 1) g.fx.text(`Combo ×${g.combo}`, g.W / 2, g.gy - 60, { size: 24 });
  g.water = Math.max(0, g.water - 0.035 - g.combo * 0.01);
  g.sfx.good();
  if (g.combo >= 3) g.sfx.coin();
  [a, b].forEach((o, i) => {
    const p = pos(g, o);
    g.walkers.push({ kind: o.kind, x: p.x, y: p.y, k: 0, i });
    g.fx.burst(p.x, p.y, { n: 8, colors: ['#fff3c4', '#9fe0ff'], speed: 120, grav: 100 });
  });
  // Remove the two, let the herd above step down, and new animals arrive at the top
  for (const o of [a, b]) {
    g.grid = g.grid.filter(x => x !== o);
    for (const x of g.grid) if (x.c === o.c && x.r < o.r) x.r++;
  }
  for (let c = 0; c < COLS; c++) {
    const have = g.grid.filter(x => x.c === c).length;
    for (let k = 0; k < ROWS - have; k++) { const n = newCell(g, c, ROWS - have - 1 - k, -1 - k); g.grid.push(n); }
  }
  ensurePair(g);
  hud(g);
}

// There is always at least one pair to find.
function ensurePair(g) {
  const count = {};
  for (const o of g.grid) count[o.kind] = (count[o.kind] || 0) + 1;
  if (Object.values(count).some(n => n >= 2)) return;
  const [a, b] = g.grid;
  b.kind = a.kind;
}

function hud(g) { g.info(`<span class="chip">${g.pairs} ${g.pairs === 1 ? 'pair' : 'pairs'} aboard</span>`); }
const pos = (g, o) => ({ x: g.gx + o.c * g.cell + g.cell / 2, y: g.gy + o.y * g.cell + g.cell / 2 });

// ---------- drawing ----------
function draw(g, c) {
  const { W, H } = g;
  const storm = Math.min(1, g.t / 90);
  const sky = c.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, mix('#7fa6c4', '#2d3646', storm)); sky.addColorStop(1, mix('#d9cfb8', '#5a6270', storm));
  c.fillStyle = sky; c.fillRect(0, 0, W, H);
  // The ark on Ararat's shoulder
  ark(g, c);
  // Hillside
  c.fillStyle = '#6f7a46';
  c.beginPath(); c.moveTo(0, g.gy - 6); c.quadraticCurveTo(W / 2, g.gy - 40, W, g.gy - 6); c.lineTo(W, H); c.lineTo(0, H); c.fill();
  // Animals on marble medallions
  for (const o of g.grid) {
    const p = pos(g, o);
    if (p.y < g.gy - g.cell) continue;
    const r = g.cell * 0.44 * (1 + o.pop * 0.12);
    const x = p.x + (o.shake ? Math.sin(o.shake * 40) * 5 * o.shake : 0);
    c.fillStyle = 'rgba(0,0,0,0.3)'; c.beginPath(); c.arc(x + 2, p.y + 4, r, 0, 7); c.fill();
    c.fillStyle = gold(c, x - r, p.y - r, x + r, p.y + r); c.beginPath(); c.arc(x, p.y, r, 0, 7); c.fill();
    c.fillStyle = pattern(c, g.sel === o ? 'verde' : 'marble'); c.beginPath(); c.arc(x, p.y, r * 0.86, 0, 7); c.fill();
    const sh = c.createRadialGradient(x - r * 0.4, p.y - r * 0.5, 1, x, p.y, r);
    sh.addColorStop(0, 'rgba(255,255,255,0.55)'); sh.addColorStop(0.6, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.2)');
    c.fillStyle = sh; c.beginPath(); c.arc(x, p.y, r * 0.86, 0, 7); c.fill();
    const gl = glyph(ANIMALS[o.kind], Math.round(g.cell * 0.5));
    c.drawImage(gl, x - gl.width / 2, p.y - gl.height / 2);
    if (g.sel === o) { c.strokeStyle = '#fff3c4'; c.lineWidth = 3; c.beginPath(); c.arc(x, p.y, r + 3, 0, 7); c.stroke(); }
  }
  // Animals walking up the ramp
  for (const w of g.walkers) {
    const tx = g.W * 0.5 + (w.i ? 14 : -14), ty = g.arkY - 40;
    const k = w.k * w.k * (3 - 2 * w.k);
    const x = w.x + (tx - w.x) * k, y = w.y + (ty - w.y) * k - Math.sin(k * Math.PI) * 40;
    const gl = glyph(ANIMALS[w.kind], Math.round(g.cell * 0.5 * (1 - k * 0.5)));
    c.globalAlpha = 1 - Math.max(0, k - 0.8) * 5;
    c.drawImage(gl, x - gl.width / 2, y - gl.height / 2);
    c.globalAlpha = 1;
  }
  // The flood rises from below
  const wy = H - (H - g.gy + 10) * g.water;
  const wg = c.createLinearGradient(0, wy, 0, H);
  wg.addColorStop(0, 'rgba(70,120,150,0.78)'); wg.addColorStop(1, 'rgba(20,45,70,0.92)');
  c.fillStyle = wg;
  c.beginPath(); c.moveTo(0, wy);
  for (let x = 0; x <= W; x += 12) c.lineTo(x, wy + Math.sin(x * 0.04 + g.t * 3) * 4);
  c.lineTo(W, H); c.lineTo(0, H); c.fill();
  c.strokeStyle = 'rgba(230,248,255,0.7)'; c.lineWidth = 2;
  c.beginPath(); for (let x = 0; x <= W; x += 12) { const y = wy + Math.sin(x * 0.04 + g.t * 3) * 4; x ? c.lineTo(x, y) : c.moveTo(x, y); } c.stroke();
  // Rain
  c.strokeStyle = `rgba(210,225,240,${0.25 + storm * 0.35})`; c.lineWidth = 1;
  const n = Math.round(g.drops.length * g.q.particles);
  c.beginPath();
  for (let i = 0; i < n; i++) { const d = g.drops[i]; const x = d.x * W, y = d.y * H; c.moveTo(x, y); c.lineTo(x - 4, y + 14 * d.s); }
  c.stroke();
  vignette(c, W, H, 0.45);
}

function ark(g, c) {
  const W = g.W, y = g.arkY, w = Math.min(W * 0.7, 340), x = (W - w) / 2;
  const top = Math.max(100, y - w * 0.32);
  // Hull
  const hull = c.createLinearGradient(0, top, 0, y);
  hull.addColorStop(0, '#8a5a2b'); hull.addColorStop(1, '#4a2c12');
  c.fillStyle = hull;
  c.beginPath(); c.moveTo(x, top + (y - top) * 0.45); c.lineTo(x + w, top + (y - top) * 0.45); c.lineTo(x + w * 0.9, y); c.lineTo(x + w * 0.1, y); c.closePath(); c.fill();
  c.strokeStyle = 'rgba(30,15,5,0.5)'; c.lineWidth = 1;
  for (let k = 1; k < 4; k++) { const yy = top + (y - top) * (0.45 + k * 0.13); c.beginPath(); c.moveTo(x + w * 0.03 * k, yy); c.lineTo(x + w - w * 0.03 * k, yy); c.stroke(); }
  // House on deck
  c.fillStyle = '#9c6a36'; c.fillRect(x + w * 0.22, top + (y - top) * 0.12, w * 0.56, (y - top) * 0.34);
  c.fillStyle = '#5b3716'; c.beginPath(); c.moveTo(x + w * 0.18, top + (y - top) * 0.14); c.lineTo(W / 2, top); c.lineTo(x + w * 0.82, top + (y - top) * 0.14); c.fill();
  // The open door and ramp
  c.fillStyle = '#1b0f06'; c.fillRect(W / 2 - 14, top + (y - top) * 0.5, 28, (y - top) * 0.32);
  c.strokeStyle = '#6b4520'; c.lineWidth = 6; c.beginPath(); c.moveTo(W / 2, top + (y - top) * 0.82); c.lineTo(W / 2, y + 16); c.stroke();
}

function mix(a, b, t) {
  const p = s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16));
  const A = p(a), B = p(b);
  return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(',')})`;
}

def.endText = g => g.endMsg || `${g.pairs} pairs safe in the ark`;
def.thumbView = { W: 300, H: 520, x: 0, y: 120, w: 300, h: 310 };
def.thumb = g => { g.sel = g.grid[12]; g.water = 0.22; };
export function start(ctx) { return runGame(def, ctx); }
export { def };
export const BOT = { typical: 1400, spread: 800 };
