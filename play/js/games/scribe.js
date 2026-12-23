// Scribe's Duel — a verse lies scattered across marble tablets. Tap the words in order and the
// quill writes them back onto the scroll. Five verses; speed and a clean hand score most.
// In a match both scribes get the same verses, and the live bar shows who is ahead.
import { runGame } from './shell.js';
import { pattern, rr, scroll, vignette, gold, wrap } from '../engine/art.js';
import { VERSES } from '../data/verses.js';
import { shuffleWith } from '../ui.js';

const ROUNDS = 5;

const def = {
  id: 'scribe', title: "Scribe's Duel", duration: 150,
  howTo: ['A verse is scattered across the tablets.', 'Tap the words in the right order to write it back on the scroll.', 'Five verses. Be quick and careful: a wrong word costs points.'],
  init(g) {
    const pool = VERSES.filter(([, t]) => t.split(' ').length <= 14 && t.split(' ').length >= 6);
    g.set = shuffleWith(pool, g.rnd).slice(0, ROUNDS);
    g.round = -1;
    g.ink = [];
    nextVerse(g);
  },
  resize(g) { if (g.tiles) placeTiles(g); },
  update(g, dt) {
    for (const t of g.tiles) {
      t.shake = Math.max(0, t.shake - dt * 3);
      if (t.fly != null) { t.fly += dt * 3.2; if (t.fly >= 1) t.gone = true; }
    }
    for (const i of g.ink) i.k = Math.min(1, i.k + dt * 4);
    if (g.pause > 0) { g.pause -= dt; if (g.pause <= 0) nextVerse(g); }
  },
  draw,
  down(g, p) {
    if (g.pause > 0) return;
    const t = g.tiles.find(t => !t.used && p.x >= t.x && p.x <= t.x + t.w && p.y >= t.y && p.y <= t.y + t.h);
    if (!t) return;
    const want = g.words[g.pos];
    if (norm(t.word) === norm(want)) {
      t.used = true; t.fly = 0; t.from = { x: t.x + t.w / 2, y: t.y + t.h / 2 };
      g.ink.push({ word: want, k: 0 });
      g.pos++;
      g.sfx.click();
      if (g.pos >= g.words.length) finishVerse(g);
    } else {
      t.shake = 1; g.mistakes++;
      g.sfx.bad();
      g.add(-15, t.x + t.w / 2, t.y);
    }
  },
};

const norm = w => w.toLowerCase().replace(/[^a-z']/g, '');

function nextVerse(g) {
  g.round++;
  if (g.round >= ROUNDS) return g.over('done');
  const [ref, text] = g.set[g.round];
  g.ref = ref; g.text = text;
  g.words = text.split(' ');
  g.pos = 0; g.mistakes = 0; g.started = g.t; g.ink = [];
  g.tiles = shuffleWith(g.words.map((w, i) => ({ word: w, i })), g.rnd).map(o => ({ ...o, used: false, shake: 0 }));
  g.verse = [ref, text];
  placeTiles(g);
  g.info(`<span class="chip">Verse ${g.round + 1}/${ROUNDS}</span><span class="chip">${ref}</span>`);
}

function finishVerse(g) {
  const secs = g.t - g.started;
  const speed = Math.max(0, Math.round((28 - secs) * 9));
  const clean = g.mistakes === 0 ? 60 : 0;
  const pts = 100 + speed + clean;
  g.add(pts, g.W / 2, g.H * 0.32, '#bff3c0');
  g.fx.text(g.mistakes === 0 ? 'A clean hand!' : 'Written!', g.W / 2, g.H * 0.26, { size: 30, life: 1.2 });
  g.sfx.great();
  g.fx.burst(g.W / 2, g.H * 0.3, { n: 22, colors: ['#ffe39a', '#fff', '#c9a14a'], speed: 260 });
  g.pause = 1.1;
}

function placeTiles(g) {
  const c = g.stage.ctx;
  const fs = Math.max(15, Math.min(21, g.W / 22));
  c.font = `700 ${fs}px "Cinzel", serif`;
  const padX = 14, h = fs * 2.3, gap = 10;
  const maxW = Math.min(g.W - 24, 560);
  const top = g.H * 0.5;
  let rows = [[]], rowW = [0];
  for (const t of g.tiles) {
    t.w = c.measureText(t.word).width + padX * 2; t.h = h; t.fs = fs;
    const r = rows.length - 1;
    if (rowW[r] + t.w + (rows[r].length ? gap : 0) > maxW && rows[r].length) { rows.push([]); rowW.push(0); }
    const rr2 = rows.length - 1;
    rowW[rr2] += t.w + (rows[rr2].length ? gap : 0);
    rows[rr2].push(t);
  }
  rows.forEach((row, ri) => {
    let x = (g.W - rowW[ri]) / 2;
    for (const t of row) { t.x = x; t.y = top + ri * (h + gap * 1.4); x += t.w + gap; }
  });
}

// ---------- drawing ----------
function draw(g, c) {
  const { W, H } = g;
  // A scriptorium desk of dark wood under candle light
  const wood = c.createLinearGradient(0, 0, 0, H);
  wood.addColorStop(0, '#3a2414'); wood.addColorStop(1, '#1d110a');
  c.fillStyle = wood; c.fillRect(0, 0, W, H);
  c.strokeStyle = 'rgba(0,0,0,0.25)'; c.lineWidth = 1;
  for (let y = 0; y < H; y += 7) { c.beginPath(); c.moveTo(0, y + Math.sin(y) * 2); c.lineTo(W, y + Math.sin(y * 0.7) * 3); c.stroke(); }
  const candle = c.createRadialGradient(W * 0.85, H * 0.12, 10, W * 0.85, H * 0.12, Math.max(W, H) * 0.8);
  candle.addColorStop(0, 'rgba(255,200,120,0.35)'); candle.addColorStop(1, 'rgba(255,200,120,0)');
  c.fillStyle = candle; c.fillRect(0, 0, W, H);

  // The scroll being written
  const sw = Math.min(W - 30, 560), sx = (W - sw) / 2, sy = 104, sh = H * 0.5 - sy - 22;
  scroll(c, sx, sy, sw, sh);
  // Ruled lines
  c.strokeStyle = 'rgba(140,100,50,0.18)'; c.lineWidth = 1;
  for (let y = sy + 34; y < sy + sh - 10; y += 30) { c.beginPath(); c.moveTo(sx + 26, y); c.lineTo(sx + sw - 26, y); c.stroke(); }
  // Illuminated first letter, then the words written so far
  const fs = Math.max(17, Math.min(24, W / 19));
  c.font = `italic ${fs}px "IM Fell English", serif`;
  const written = g.ink.map(i => i.word).join(' ');
  const lines = wrap(c, written || ' ', sw - 90);
  c.textAlign = 'left'; c.textBaseline = 'alphabetic';
  const x0 = sx + 34;
  lines.forEach((l, i) => {
    const y = sy + 30 + i * 30;
    if (i === 0 && l.trim()) {
      // Drop cap in red and gold
      const cap = l[0];
      c.font = `900 ${fs * 1.9}px "Cinzel Decorative", "Cinzel", serif`;
      c.fillStyle = '#8f1c1c'; c.fillText(cap, x0, y + fs * 0.45);
      const cw = c.measureText(cap).width + 4;
      c.font = `italic ${fs}px "IM Fell English", serif`;
      c.fillStyle = '#2a1608'; c.fillText(l.slice(1), x0 + cw, y);
    } else { c.fillStyle = '#2a1608'; c.fillText(l, x0, y); }
  });
  // The quill at the end of the writing
  const last = lines[lines.length - 1] || '';
  const qx = x0 + c.measureText(last).width + (lines.length === 1 ? 30 : 6), qy = sy + 30 + (lines.length - 1) * 30;
  quill(c, Math.min(qx, sx + sw - 30), qy, g.t);
  c.font = '700 12px "Cinzel", serif'; c.textAlign = 'right'; c.fillStyle = 'rgba(90,55,20,0.8)';
  c.fillText(g.ref || '', sx + sw - 30, sy + sh - 12);
  // Progress dots
  c.textAlign = 'center';
  for (let i = 0; i < ROUNDS; i++) { c.fillStyle = i < g.round ? '#e6c068' : i === g.round ? '#fff3c4' : 'rgba(255,255,255,0.2)'; c.beginPath(); c.arc(W / 2 + (i - 2) * 16, H * 0.5 - 6, 4, 0, 7); c.fill(); }

  // Tablets
  for (const t of g.tiles) {
    if (t.gone) continue;
    let x = t.x, y = t.y, a = 1, s = 1;
    if (t.fly != null) {
      const k = t.fly;
      x = t.from.x + (qx - t.from.x) * k - t.w / 2; y = t.from.y + (qy - t.from.y) * k - t.h / 2 - Math.sin(k * Math.PI) * 60;
      a = 1 - k; s = 1 - k * 0.5;
    }
    if (t.shake) x += Math.sin(t.shake * 40) * 6 * t.shake;
    c.save();
    c.globalAlpha = a;
    c.translate(x + t.w / 2, y + t.h / 2); c.scale(s, s); c.translate(-t.w / 2, -t.h / 2);
    c.fillStyle = 'rgba(0,0,0,0.4)'; rr(c, 2, 5, t.w, t.h, 8); c.fill();
    c.fillStyle = '#a39a8c'; rr(c, 0, 3, t.w, t.h, 8); c.fill();
    c.fillStyle = pattern(c, t.shake ? 'rosso' : 'marble'); rr(c, 0, 0, t.w, t.h, 8); c.fill();
    const sh = c.createLinearGradient(0, 0, 0, t.h); sh.addColorStop(0, 'rgba(255,255,255,0.5)'); sh.addColorStop(0.5, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.12)');
    c.fillStyle = sh; rr(c, 0, 0, t.w, t.h, 8); c.fill();
    c.strokeStyle = gold(c, 0, 0, t.w, t.h); c.lineWidth = 1.5; rr(c, 3, 3, t.w - 6, t.h - 6, 6); c.stroke();
    c.font = `700 ${t.fs}px "Cinzel", serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = 'rgba(255,255,255,0.7)'; c.fillText(t.word, t.w / 2, t.h / 2 + 1.5);
    c.fillStyle = '#3a2c1e'; c.fillText(t.word, t.w / 2, t.h / 2);
    c.restore();
  }
  vignette(c, W, H, 0.5);
}

function quill(c, x, y, t) {
  c.save();
  c.translate(x, y - 2); c.rotate(0.55 + Math.sin(t * 3) * 0.05);
  const f = c.createLinearGradient(0, -60, 10, 0);
  f.addColorStop(0, '#fffdf6'); f.addColorStop(1, '#cfc6b4');
  c.fillStyle = f;
  c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(-14, -30, -4, -64); c.quadraticCurveTo(10, -34, 3, 0); c.closePath(); c.fill();
  c.strokeStyle = '#8a7f6c'; c.lineWidth = 1; c.beginPath(); c.moveTo(1, 0); c.quadraticCurveTo(-2, -32, -4, -62); c.stroke();
  c.fillStyle = '#1b120a'; c.beginPath(); c.moveTo(-1, 0); c.lineTo(3, 0); c.lineTo(1, 7); c.fill();
  c.restore();
}

def.thumb = g => { for (let i = 0; i < 4; i++) { g.ink.push({ word: g.words[i], k: 1 }); const t = g.tiles.find(t => t.i === i); t.used = true; t.gone = true; } g.pos = 4; };
export function start(ctx) { return runGame(def, ctx); }
export { def };
export const BOT = { typical: 1200, spread: 500 };
