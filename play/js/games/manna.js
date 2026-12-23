// Manna Fall — at dawn the words of a verse fall over the camp like manna. Slide your basket to
// catch the NEXT word of the verse; a wrong word costs a heart. Finish the verse for a big bonus,
// then the next one begins, faster.
import { runGame } from './shell.js';
import { pattern, rr, scroll, vignette, gold, wrap } from '../engine/art.js';
import { VERSES } from '../data/verses.js';
import { shuffleWith } from '../ui.js';

const def = {
  id: 'manna', title: 'Manna Fall', duration: 120, lives: 3,
  howTo: ['Slide your finger to move the basket (or use the arrow keys).', 'Catch the NEXT word of the verse. A wrong word costs a heart.', 'Complete the verse for a big bonus. Catch the quail for extra points.'],
  init(g) {
    g.queue = shuffleWith(VERSES.filter(([, t]) => t.split(' ').length <= 16), g.rnd);
    g.vi = -1;
    g.falling = []; g.spawn = 1.2; g.bx = g.W / 2; g.tx = g.W / 2; g.streak = 0; g.done = 0;
    g.camp = Array.from({ length: 7 }, (_, i) => ({ x: (i + 0.5) / 7 + (g.rnd() - 0.5) * 0.06, s: 0.7 + g.rnd() * 0.5 }));
    layout(g);
    nextVerse(g);
  },
  resize: layout,
  update(g, dt) {
    g.bx += (g.tx - g.bx) * Math.min(1, dt * 16);
    if (g.keyDir) g.tx = clampX(g, g.tx + g.keyDir * 520 * dt);
    g.spawn -= dt;
    if (g.spawn <= 0) { spawn(g); g.spawn = Math.max(0.55, 1.15 - g.t * 0.004); }
    const speed = 95 + g.t * 1.1 + g.done * 10;
    for (const f of g.falling) {
      f.y += (f.quail ? speed * 0.6 : speed) * dt * f.v;
      if (f.quail) f.x += Math.sin(g.t * 3 + f.ph) * 60 * dt + f.dx * dt;
      f.rot = Math.sin(g.t * 2 + f.ph) * 0.12;
      // Into the basket?
      if (!f.gone && f.y > g.basketY - 18 && f.y < g.basketY + 16 && Math.abs(f.x - g.bx) < g.bw / 2 + f.w * 0.25) catchIt(g, f);
      if (f.y > g.H + 40) f.gone = true;
    }
    g.falling = g.falling.filter(f => !f.gone);
  },
  draw,
  down(g, p) { g.tx = clampX(g, p.x); },
  move(g, p) { g.tx = clampX(g, p.x); },
  key(g, k, e) {
    if (k === 'ArrowLeft' || k === 'a') g.keyDir = -1;
    else if (k === 'ArrowRight' || k === 'd') g.keyDir = 1;
    else return false;
    const stop = ev => { if (ev.key === k) { g.keyDir = 0; removeEventListener('keyup', stop); } };
    addEventListener('keyup', stop);
  },
};

const clampX = (g, x) => Math.max(g.bw / 2 + 8, Math.min(g.W - g.bw / 2 - 8, x));
function layout(g) { g.bw = Math.min(120, g.W * 0.28); g.basketY = g.H - 70; g.tx = clampX(g, g.tx || g.W / 2); }

function nextVerse(g) {
  g.vi++;
  const [ref, text] = g.queue[g.vi % g.queue.length];
  g.verse = [ref, text];
  g.words = text.split(' ');
  g.pos = 0;
  g.falling.forEach(f => { f.gone = true; });
  g.info(`<span class="chip">${ref}</span><span class="chip">${g.done} verses</span>`);
}

function spawn(g) {
  const c = g.stage.ctx;
  const quail = g.rnd() < 0.06;
  let word;
  if (quail) word = '';
  else if (g.rnd() < 0.5) word = g.words[g.pos];
  else {
    // A decoy: a word from later in the verse or from another verse
    const later = g.words.slice(g.pos + 1);
    const other = g.queue[(g.vi + 1 + Math.floor(g.rnd() * 5)) % g.queue.length][1].split(' ');
    const src = later.length && g.rnd() < 0.5 ? later : other;
    word = src[Math.floor(g.rnd() * src.length)];
    if (norm(word) === norm(g.words[g.pos])) word = g.words[g.pos];
  }
  c.font = '700 16px "Cinzel", serif';
  const w = quail ? 40 : Math.max(64, c.measureText(word).width + 30);
  const x = w / 2 + 10 + g.rnd() * (g.W - w - 20);
  g.falling.push({ word, w, x, y: 70, v: 0.85 + g.rnd() * 0.3, ph: g.rnd() * 6, rot: 0, quail, dx: (g.rnd() - 0.5) * 40 });
}

const norm = w => w.toLowerCase().replace(/[^a-z']/g, '');

function catchIt(g, f) {
  f.gone = true;
  if (f.quail) { g.add(100, f.x, f.y - 30, '#bff3c0'); g.sfx.coin(); g.fx.burst(f.x, f.y, { n: 10, colors: ['#c9a27a', '#fff'], speed: 160 }); return; }
  if (norm(f.word) === norm(g.words[g.pos])) {
    g.pos++; g.streak++;
    g.add(30 + Math.min(g.streak, 10) * 5, f.x, f.y - 30);
    g.sfx.good();
    g.fx.burst(f.x, g.basketY - 10, { n: 8, colors: ['#fff8e0', '#e6c068'], speed: 120, grav: 200 });
    if (g.pos >= g.words.length) {
      g.done++;
      g.add(200, g.W / 2, g.H * 0.4, '#bff3c0');
      g.fx.text('Verse complete!', g.W / 2, g.H * 0.34, { size: 30, life: 1.3 });
      g.sfx.great();
      nextVerse(g);
    }
  } else {
    g.streak = 0;
    g.fx.text(f.word, f.x, f.y - 30, { color: '#ff9a8a', size: 20 });
    g.hit();
  }
}

// ---------- drawing ----------
function draw(g, c) {
  const { W, H } = g;
  // Dawn over the wilderness
  const sky = c.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#5f6f9a'); sky.addColorStop(0.45, '#e9b68a'); sky.addColorStop(0.75, '#f6dcae'); sky.addColorStop(1, '#c9a26e');
  c.fillStyle = sky; c.fillRect(0, 0, W, H);
  const sun = c.createRadialGradient(W * 0.3, H * 0.62, 5, W * 0.3, H * 0.62, H * 0.5);
  sun.addColorStop(0, 'rgba(255,240,200,0.9)'); sun.addColorStop(0.2, 'rgba(255,220,160,0.35)'); sun.addColorStop(1, 'rgba(255,220,160,0)');
  c.fillStyle = sun; c.fillRect(0, 0, W, H);
  // Mount Sinai far off
  const base = H * 0.78;
  const ridge = (pts, col) => { c.fillStyle = col; c.beginPath(); c.moveTo(pts[0][0] * W, base); for (const [x, y] of pts) c.lineTo(x * W, H * y); c.lineTo(pts[pts.length - 1][0] * W, base); c.fill(); };
  ridge([[0, 0.7], [0.12, 0.64], [0.22, 0.68], [0.3, 0.66], [0.42, 0.72]], 'rgba(150,110,90,0.55)');
  const mt = c.createLinearGradient(W * 0.55, H * 0.5, W * 0.8, H * 0.75);
  mt.addColorStop(0, '#b0866a'); mt.addColorStop(0.5, '#8a6650'); mt.addColorStop(1, '#5e4434');
  ridge([[0.38, 0.78], [0.5, 0.66], [0.58, 0.6], [0.64, 0.54], [0.67, 0.5], [0.71, 0.55], [0.78, 0.58], [0.86, 0.66], [1, 0.7]], mt);
  c.strokeStyle = 'rgba(60,40,28,0.35)'; c.lineWidth = 1.2;
  for (const [x0, y0, x1, y1] of [[0.67, 0.5, 0.6, 0.7], [0.67, 0.5, 0.72, 0.68], [0.71, 0.55, 0.8, 0.72], [0.58, 0.6, 0.52, 0.74]]) { c.beginPath(); c.moveTo(x0 * W, y0 * H); c.lineTo(x1 * W, y1 * H); c.stroke(); }
  // The cloud of glory resting on the mountain
  c.fillStyle = 'rgba(255,248,230,0.55)'; for (const [x, y, r] of [[0.64, 0.5, 0.06], [0.69, 0.48, 0.07], [0.74, 0.51, 0.05]]) { c.beginPath(); c.arc(x * W, y * H, r * W, 0, 7); c.fill(); }
  // Tents of the camp
  const ground = H * 0.78;
  c.fillStyle = pattern(c, 'sand'); c.fillRect(0, ground, W, H - ground);
  c.fillStyle = 'rgba(110,70,30,0.2)'; c.fillRect(0, ground, W, H - ground);
  for (const t of g.camp) tent(c, t.x * W, ground + 6, 34 * t.s);
  // Falling manna
  for (const f of g.falling) {
    c.save(); c.translate(f.x, f.y); c.rotate(f.rot);
    if (f.quail) quailBird(c, g.t);
    else {
      c.fillStyle = 'rgba(0,0,0,0.18)'; rr(c, -f.w / 2 + 2, -15, f.w, 32, 16); c.fill();
      const mg = c.createLinearGradient(0, -16, 0, 16);
      mg.addColorStop(0, '#fffdf3'); mg.addColorStop(1, '#e8dcc0');
      c.fillStyle = mg; rr(c, -f.w / 2, -17, f.w, 32, 16); c.fill();
      c.fillStyle = 'rgba(200,170,110,0.25)'; for (let i = 0; i < 6; i++) { c.beginPath(); c.arc(-f.w / 2 + 10 + (i * 37 % (f.w - 20)), -8 + (i * 13 % 18), 1.6, 0, 7); c.fill(); }
      c.font = '700 16px "Cinzel", serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillStyle = '#4a3218'; c.fillText(f.word, 0, 0);
    }
    c.restore();
  }
  // The basket
  basket(g, c);
  // The verse so far
  verseScroll(g, c);
  vignette(c, W, H, 0.35);
}

function tent(c, x, y, s) {
  c.fillStyle = '#5b3a20'; c.beginPath(); c.moveTo(x - s, y); c.lineTo(x, y - s * 0.8); c.lineTo(x + s, y); c.fill();
  c.fillStyle = '#7e5634'; c.beginPath(); c.moveTo(x - s * 0.15, y); c.lineTo(x, y - s * 0.8); c.lineTo(x + s, y); c.fill();
  c.fillStyle = '#1e120a'; c.beginPath(); c.moveTo(x - s * 0.15, y); c.lineTo(x, y - s * 0.4); c.lineTo(x + s * 0.15, y); c.fill();
}
function quailBird(c, t) {
  c.fillStyle = '#8b6a4a'; c.beginPath(); c.ellipse(0, 0, 16, 11, 0, 0, 7); c.fill();
  c.fillStyle = '#a5845f'; c.beginPath(); c.ellipse(-4, -4 - Math.abs(Math.sin(t * 14)) * 8, 10, 5, -0.4, 0, 7); c.fill();
  c.fillStyle = '#6e5236'; c.beginPath(); c.arc(13, -5, 6, 0, 7); c.fill();
  c.fillStyle = '#e0b040'; c.beginPath(); c.moveTo(18, -5); c.lineTo(23, -3); c.lineTo(18, -2); c.fill();
}
function basket(g, c) {
  const x = g.bx, y = g.basketY, w = g.bw;
  c.fillStyle = 'rgba(0,0,0,0.3)'; c.beginPath(); c.ellipse(x, y + 26, w * 0.5, 7, 0, 0, 7); c.fill();
  const bg = c.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
  bg.addColorStop(0, '#6e4520'); bg.addColorStop(0.5, '#c69a5a'); bg.addColorStop(1, '#5e3a17');
  c.fillStyle = bg;
  c.beginPath(); c.moveTo(x - w / 2, y - 12); c.lineTo(x + w / 2, y - 12); c.lineTo(x + w * 0.4, y + 24); c.lineTo(x - w * 0.4, y + 24); c.closePath(); c.fill();
  c.strokeStyle = 'rgba(60,35,12,0.6)'; c.lineWidth = 1.5;
  for (let i = 1; i < 4; i++) { const yy = y - 12 + i * 9; c.beginPath(); c.moveTo(x - w / 2 + i * 2, yy); c.lineTo(x + w / 2 - i * 2, yy); c.stroke(); }
  for (let i = -3; i <= 3; i++) { c.beginPath(); c.moveTo(x + i * w / 8, y - 12); c.lineTo(x + i * w / 9.5, y + 24); c.stroke(); }
  c.fillStyle = gold(c, x - w / 2, 0, x + w / 2, 0); rr(c, x - w / 2 - 4, y - 17, w + 8, 8, 4); c.fill();
}
function verseScroll(g, c) {
  const W = g.W, w = Math.min(W - 30, 560), x = (W - w) / 2, y = 104;
  c.font = 'italic 17px "IM Fell English", serif';
  const text = g.words.map((wd, i) => (i < g.pos ? wd : i === g.pos ? '［ ? ］' : '…')).join(' ');
  const lines = wrap(c, text, w - 70);
  const h = 22 + lines.length * 22;
  scroll(c, x, y, w, h);
  c.textAlign = 'center'; c.textBaseline = 'middle';
  lines.forEach((l, i) => { c.fillStyle = '#3b2410'; c.fillText(l, W / 2, y + 22 + i * 22); });
}

def.thumb = g => { for (let i = 0; i < 5; i++) spawn(g); g.falling.forEach((f, i) => { f.y = 160 + i * 70; }); g.pos = 3; };
export function start(ctx) { return runGame(def, ctx); }
export { def };
export const BOT = { typical: 1500, spread: 800 };
