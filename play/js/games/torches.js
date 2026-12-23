// Gideon's Torches — night over the camp of Midian. Clay jars break in turn to show their torches;
// watch, then break them yourself in the same order. Each round the pattern grows by one and plays
// faster. Two mistakes and the night is over.
import { runGame } from './shell.js';
import { vignette, gold } from '../engine/art.js';
import { sfx } from '../engine/sound.js';

const JARS = 6;
const TONES = [262, 294, 330, 392, 440, 523, 587, 659];
const VERSES = [
  ['Judges 7:20', 'They brake the pitchers, and held the lamps in their left hands, and cried, The sword of the LORD, and of Gideon.'],
  ['Judges 6:12', 'The LORD is with thee, thou mighty man of valour.'],
  ['Zechariah 4:6', 'Not by might, nor by power, but by my spirit, saith the LORD of hosts.'],
  ['2 Corinthians 4:7', 'We have this treasure in earthen vessels, that the excellency of the power may be of God.'],
];

const def = {
  id: 'torches', title: "Gideon's Torches", duration: 0, lives: 2,
  howTo: ['Watch the jars break and their torches blaze, one after another.', 'Then tap the jars in the same order.', 'Each round adds one more and plays faster. Two mistakes and the night ends.'],
  init(g) {
    g.verse = VERSES[Math.floor(g.rnd() * VERSES.length)];
    g.seq = []; for (let i = 0; i < 60; i++) { let n; do { n = Math.floor(g.rnd() * JARS); } while (i && n === g.seq[i - 1] && g.rnd() < 0.6); g.seq.push(n); }
    g.len = 3; g.round = 0;
    g.lit = new Array(JARS).fill(0); g.broken = new Array(JARS).fill(0);
    g.phase = 'wait'; g.timer = 0.8; g.step = 0; g.input = 0;
    g.stars = Array.from({ length: 80 }, () => ({ x: g.rnd(), y: g.rnd() * 0.5, r: g.rnd() }));
    layout(g);
    hud(g);
  },
  resize: layout,
  update(g, dt) {
    for (let i = 0; i < JARS; i++) { g.lit[i] = Math.max(0, g.lit[i] - dt * 1.6); g.broken[i] = Math.max(0, g.broken[i] - dt * 1.2); }
    g.timer -= dt;
    if (g.phase === 'wait' && g.timer <= 0) { g.phase = 'show'; g.step = 0; g.timer = 0.2; }
    if (g.phase === 'show' && g.timer <= 0) {
      if (g.step < g.len) { light(g, g.seq[g.step]); g.step++; g.timer = gap(g); }
      else { g.phase = 'input'; g.input = 0; g.inputStart = g.t; hud(g); }
    }
  },
  draw,
  down(g, p) {
    if (g.phase !== 'input') return;
    const j = jarAt(g, p.x, p.y);
    if (j < 0) return;
    if (j === g.seq[g.input]) {
      light(g, j);
      g.input++;
      g.add(10);
      if (g.input >= g.len) roundWon(g);
    } else {
      g.broken[j] = 1;
      sfx.shatter();
      g.fx.burst(g.jars[j].x, g.jars[j].y, { n: 12, colors: ['#9a5a34', '#6e3c1f'], shape: 'shard', speed: 200 });
      g.hit();
      if (!g.ended) { g.fx.text('Watch again', g.W / 2, g.H * 0.3, { color: '#ff9a8a' }); g.phase = 'wait'; g.timer = 1.2; hud(g); }
    }
  },
  key(g, k) { const n = Number(k); if (n >= 1 && n <= JARS) def.down(g, { x: g.jars[n - 1].x, y: g.jars[n - 1].y }); else return false; },
};

const gap = g => Math.max(0.28, 0.62 - g.round * 0.03);

function light(g, j) {
  g.lit[j] = 1; g.broken[j] = 1;
  sfx.shatter(); sfx.bell(TONES[j]);
  sfx.fire();
  const J = g.jars[j];
  g.fx.burst(J.x, J.y + J.r * 0.2, { n: 10, colors: ['#a8653a', '#7a4222', '#c98a5a'], shape: 'shard', speed: 220, size: 4 });
  g.fx.burst(J.x, J.y - J.r * 0.6, { n: 12, colors: ['#ffd27a', '#ff9a3c', '#fff1c0'], speed: 140, grav: -200, life: 0.7, size: 3 });
  g.buzz(12);
}

function roundWon(g) {
  const secs = g.t - g.inputStart;
  const bonus = g.len * 20 + Math.max(0, Math.round((g.len * 0.9 - secs) * 15));
  g.add(bonus, g.W / 2, g.H * 0.28, '#bff3c0');
  g.fx.text(['Well done!', 'The sword of the LORD!', 'Keep watch!', 'Mighty!'][g.round % 4], g.W / 2, g.H * 0.22, { size: 26 });
  sfx.horn(233, 0, 0.5); setTimeout(() => sfx.horn(294, 0, 0.6), 220);
  g.round++; g.len++;
  g.phase = 'wait'; g.timer = 1.1;
  hud(g);
}

function hud(g) {
  const label = g.phase === 'input' ? 'Your turn' : 'Watch…';
  g.info(`<span class="chip">Round ${g.round + 1} · ${g.len} torches</span><span class="chip ${g.phase === 'input' ? 'go' : ''}">${label}</span>`);
}

function layout(g) {
  const R = Math.min(g.W * 0.34, g.H * 0.24);
  const cx = g.W / 2, cy = g.H * 0.6;
  g.jarR = Math.min(46, R * 0.42);
  g.jars = Array.from({ length: JARS }, (_, i) => {
    const a = -Math.PI / 2 + i * Math.PI * 2 / JARS;
    return { x: cx + Math.cos(a) * R, y: cy + Math.sin(a) * R * 0.82, r: g.jarR };
  });
  g.cx = cx; g.cy = cy;
}
function jarAt(g, x, y) {
  let best = -1, bd = 1e9;
  g.jars.forEach((J, i) => { const d = Math.hypot(x - J.x, y - J.y); if (d < J.r * 1.4 && d < bd) { bd = d; best = i; } });
  return best;
}

// ---------- drawing ----------
function draw(g, c) {
  const { W, H } = g;
  const sky = c.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#070a18'); sky.addColorStop(0.55, '#141a33'); sky.addColorStop(1, '#0c0a10');
  c.fillStyle = sky; c.fillRect(0, 0, W, H);
  c.fillStyle = '#fff';
  for (const s of g.stars) { c.globalAlpha = 0.3 + 0.6 * Math.abs(Math.sin(g.t * (0.5 + s.r) + s.r * 9)) * s.r; c.fillRect(s.x * W, s.y * H, 1.5, 1.5); }
  c.globalAlpha = 1;
  // Moon
  c.fillStyle = 'rgba(240,235,210,0.9)'; c.beginPath(); c.arc(W * 0.8, H * 0.12 + 40, 18, 0, 7); c.fill();
  c.fillStyle = '#0d1226'; c.beginPath(); c.arc(W * 0.8 + 7, H * 0.12 + 36, 16, 0, 7); c.fill();
  // The camp of Midian in the valley, a few fires glowing
  const vy = H * 0.36;
  c.fillStyle = '#10121c'; c.beginPath(); c.moveTo(0, vy); for (let x = 0; x <= W; x += 30) c.lineTo(x, vy - 12 - Math.sin(x * 0.015) * 14); c.lineTo(W, H); c.lineTo(0, H); c.fill();
  for (let i = 0; i < 9; i++) {
    const x = (i + 0.5) / 9 * W, y = vy + 14 + (i % 3) * 8;
    c.fillStyle = '#1a1622'; c.beginPath(); c.moveTo(x - 14, y); c.lineTo(x, y - 14); c.lineTo(x + 14, y); c.fill();
    if (i % 3 === 1) { c.fillStyle = `rgba(255,150,60,${0.4 + Math.sin(g.t * 6 + i) * 0.15})`; c.beginPath(); c.arc(x + 20, y - 2, 2.5, 0, 7); c.fill(); }
  }
  // Glow of every lit torch on the ground
  const anyLit = g.lit.reduce((a, b) => a + b, 0);
  if (anyLit > 0) {
    const gl = c.createRadialGradient(g.cx, g.cy, 10, g.cx, g.cy, Math.max(W, H) * 0.6);
    gl.addColorStop(0, `rgba(255,170,80,${Math.min(0.35, anyLit * 0.25)})`); gl.addColorStop(1, 'rgba(255,170,80,0)');
    c.fillStyle = gl; c.fillRect(0, 0, W, H);
  }
  // Jars
  g.jars.forEach((J, i) => jar(g, c, J, g.lit[i], g.broken[i], i));
  if (g.phase === 'input') {
    c.font = '700 15px "Cinzel", serif'; c.textAlign = 'center'; c.fillStyle = 'rgba(255,236,190,0.85)';
    c.fillText(`${g.input}/${g.len}`, g.cx, g.cy + 6);
  }
  vignette(c, W, H, 0.6);
}

function jar(g, c, J, lit, broken, i) {
  const { x, y, r } = J;
  c.save();
  // Torch flame inside
  if (lit > 0) {
    const f = lit;
    if (g.q.glow) { c.shadowColor = 'rgba(255,170,60,1)'; c.shadowBlur = 40 * f; }
    const fl = c.createRadialGradient(x, y - r * 0.6, 2, x, y - r * 0.6, r * 1.6 * f + 10);
    fl.addColorStop(0, `rgba(255,245,200,${f})`); fl.addColorStop(0.3, `rgba(255,170,60,${0.8 * f})`); fl.addColorStop(1, 'rgba(255,90,20,0)');
    c.fillStyle = fl; c.beginPath(); c.arc(x, y - r * 0.6, r * 1.6 * f + 10, 0, 7); c.fill();
    c.shadowBlur = 0;
    const fh = r * (1.1 + Math.sin(g.t * 30 + i) * 0.1) * (0.5 + f * 0.5);
    c.fillStyle = `rgba(255,200,80,${f})`;
    c.beginPath(); c.moveTo(x - r * 0.25, y - r * 0.2); c.quadraticCurveTo(x - r * 0.3, y - fh * 0.8, x, y - r * 0.2 - fh); c.quadraticCurveTo(x + r * 0.3, y - fh * 0.8, x + r * 0.25, y - r * 0.2); c.fill();
    c.fillStyle = `rgba(255,250,220,${f})`;
    c.beginPath(); c.moveTo(x - r * 0.12, y - r * 0.2); c.quadraticCurveTo(x, y - fh * 0.7, x + r * 0.12, y - r * 0.2); c.fill();
  }
  // The clay pitcher (only its broken lower half shows while the torch burns)
  c.fillStyle = 'rgba(0,0,0,0.4)'; c.beginPath(); c.ellipse(x, y + r * 0.95, r * 0.7, r * 0.16, 0, 0, 7); c.fill();
  const clay = c.createLinearGradient(x - r, 0, x + r, 0);
  clay.addColorStop(0, '#4a2412'); clay.addColorStop(0.35, '#b86b3c'); clay.addColorStop(0.55, '#d08452'); clay.addColorStop(1, '#3e1d0d');
  c.fillStyle = clay;
  const half = broken > 0.05;
  c.beginPath();
  if (half) {
    c.moveTo(x - r * 0.72, y);
    for (let k = 0; k <= 6; k++) c.lineTo(x - r * 0.72 + k * r * 0.24, y + (k % 2 ? -r * 0.18 : r * 0.05));
    c.quadraticCurveTo(x + r * 0.75, y + r * 0.7, x + r * 0.35, y + r * 0.95);
    c.lineTo(x - r * 0.35, y + r * 0.95);
    c.quadraticCurveTo(x - r * 0.75, y + r * 0.7, x - r * 0.72, y);
  } else {
    c.moveTo(x - r * 0.25, y - r * 0.95);
    c.lineTo(x + r * 0.25, y - r * 0.95);
    c.quadraticCurveTo(x + r * 0.2, y - r * 0.6, x + r * 0.55, y - r * 0.35);
    c.quadraticCurveTo(x + r * 0.95, y + r * 0.1, x + r * 0.35, y + r * 0.95);
    c.lineTo(x - r * 0.35, y + r * 0.95);
    c.quadraticCurveTo(x - r * 0.95, y + r * 0.1, x - r * 0.55, y - r * 0.35);
    c.quadraticCurveTo(x - r * 0.2, y - r * 0.6, x - r * 0.25, y - r * 0.95);
  }
  c.fill();
  // Painted band and highlight
  if (!half) {
    c.strokeStyle = 'rgba(40,18,6,0.6)'; c.lineWidth = 2; c.beginPath(); c.ellipse(x, y - r * 0.05, r * 0.68, r * 0.12, 0, 0, Math.PI); c.stroke();
    c.fillStyle = 'rgba(255,230,200,0.25)'; c.beginPath(); c.ellipse(x - r * 0.35, y - r * 0.1, r * 0.1, r * 0.4, -0.2, 0, 7); c.fill();
    c.fillStyle = gold(c, x - r * 0.3, 0, x + r * 0.3, 0); c.fillRect(x - r * 0.28, y - r * 1.0, r * 0.56, r * 0.09);
  }
  c.restore();
}

def.endText = g => `${g.round} rounds · ${g.len - 1} torches remembered`;
def.thumb = g => { g.lit[0] = 1; g.broken[0] = 1; g.lit[3] = 0.8; g.broken[3] = 1; g.phase = 'input'; g.input = 1; };
export function start(ctx) { return runGame(def, ctx); }
export { def };
export const BOT = { typical: 900, spread: 500 };
