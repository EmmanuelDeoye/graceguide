// Tower of Babel — the stone swings; tap to drop it. Whatever hangs over the edge breaks off, so
// stack true. Perfect drops keep the block whole (three in a row and it grows back). Every stone
// carries the name of God in another of the world's tongues.
import { runGame } from './shell.js';
import { pattern, vignette, gold } from '../engine/art.js';

const NAMES = [
  ['God', 'English'], ['אֱלֹהִים', 'Hebrew'], ['Θεός', 'Greek'], ['Deus', 'Latin'], ['Ọlọrun', 'Yoruba'], ['Chineke', 'Igbo'],
  ['Ubangiji', 'Hausa'], ['Mungu', 'Swahili'], ['Dios', 'Spanish'], ['Dieu', 'French'], ['Gott', 'German'], ['Бог', 'Russian'],
  ['神', 'Chinese'], ['하나님', 'Korean'], ['Diyos', 'Filipino'], ['uNkulunkulu', 'Zulu'], ['Deus', 'Portuguese'], ['Mungu', 'Kiswahili'],
  ['Nyame', 'Akan'], ['Osanobua', 'Edo'], ['Abasi', 'Efik'], ['Ngai', 'Kikuyu'], ['Mulungu', 'Chichewa'], ['Dio', 'Italian'],
];
const VERSES = [
  ['Genesis 11:9', 'Therefore is the name of it called Babel; because the LORD did there confound the language of all the earth.'],
  ['Proverbs 18:10', 'The name of the LORD is a strong tower: the righteous runneth into it, and is safe.'],
  ['Psalm 127:1', 'Except the LORD build the house, they labour in vain that build it.'],
  ['Revelation 7:9', 'A great multitude, which no man could number, of all nations, and kindreds, and people, and tongues.'],
];
const PERFECT = 6;

const def = {
  id: 'babel', title: 'Tower of Babel', duration: 0, lives: 0, endDelay: 1400,
  howTo: ['The stone swings from side to side. Tap to drop it.', 'Any part hanging over the edge breaks off, so stack true.', 'Perfect drops keep the stone whole. Three in a row and it grows back.'],
  init(g) {
    g.verse = VERSES[Math.floor(g.rnd() * VERSES.length)];
    layout(g);
    g.tower = [{ x: g.W / 2 - g.baseW / 2, w: g.baseW, name: NAMES[0], tex: 'sand' }];
    g.pieces = [];
    g.combo = 0; g.camY = 0; g.floors = 0;
    g.clouds = Array.from({ length: 7 }, () => ({ x: g.rnd() * g.W, y: g.rnd(), s: 0.6 + g.rnd() * 0.8 }));
    g.stars = Array.from({ length: 60 }, () => ({ x: g.rnd(), y: g.rnd(), r: g.rnd() }));
    nextBlock(g);
    hud(g);
  },
  resize(g) { layout(g); },
  idle(g, dt) { swing(g, dt); },
  update(g, dt) {
    if (!g.drop) swing(g, dt);
    // A dropping stone
    if (g.drop) {
      g.drop.vy += 2600 * dt;
      g.drop.y += g.drop.vy * dt;
      if (g.drop.y >= 0) land(g);
    }
    for (const p of g.pieces) { p.vy += 1500 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; }
    g.pieces = g.pieces.filter(p => p.y < g.H * 2);
    const target = Math.max(0, g.tower.length - 6) * g.bh;
    g.camY += (target - g.camY) * Math.min(1, dt * 4);
  },
  draw,
  down(g) { drop(g); },
  key(g, k) { if (k === ' ' || k === 'Enter' || k === 'ArrowDown') drop(g); else return false; },
};

function layout(g) {
  g.bh = Math.max(26, Math.min(44, g.H / 19));
  g.baseW = Math.min(g.W * 0.62, 300);
  g.groundY = g.H * 0.9;
}
const topY = (g, i) => g.groundY - (i + 1) * g.bh + g.camY;

function nextBlock(g) {
  const top = g.tower[g.tower.length - 1];
  const n = g.tower.length;
  g.cur = { w: top.w, x: g.rnd() < 0.5 ? -top.w : g.W, dir: 0, name: NAMES[n % NAMES.length], tex: n % 3 === 2 ? 'marble' : 'sand' };
  g.cur.dir = g.cur.x < 0 ? 1 : -1;
  g.speed = Math.min(560, 170 + n * 9);
}
function swing(g, dt) {
  const c = g.cur; if (!c) return;
  c.x += c.dir * g.speed * dt;
  const min = -c.w * 0.4, max = g.W - c.w * 0.6;
  if (c.x > max) { c.x = max; c.dir = -1; }
  if (c.x < min) { c.x = min; c.dir = 1; }
}
function drop(g) {
  if (g.drop || !g.cur || g.ended) return;
  g.drop = { ...g.cur, y: -g.bh * 2.2, vy: 0 };
  g.cur = null;
  g.sfx.whoosh();
}

function land(g) {
  const d = g.drop; g.drop = null;
  const top = g.tower[g.tower.length - 1];
  const y = topY(g, g.tower.length);
  let off = d.x - top.x;
  if (Math.abs(off) <= PERFECT) {
    off = 0; d.x = top.x;
    g.combo++;
    if (g.combo >= 3 && d.w < g.baseW) { d.w = Math.min(g.baseW, d.w + 14); d.x -= 7; g.fx.text('Grows!', g.W / 2, y - 40, { color: '#bff3c0' }); }
    g.sfx.bell(660 + Math.min(g.combo, 8) * 60);
    g.fx.text(g.combo > 1 ? `Perfect ×${g.combo}` : 'Perfect!', g.W / 2, y - 14, { size: 28 });
    if (g.q.particles > 0.3) g.fx.burst(d.x + d.w / 2, y + g.bh, { n: 20, colors: ['#fff3c4', '#e6c068'], speed: 200, spread: Math.PI, angle: -Math.PI / 2, grav: 300 });
    g.add(10 + 15 * g.combo);
  } else {
    g.combo = 0;
    const overlap = d.w - Math.abs(off);
    if (overlap <= 0) {
      // Missed the tower: it tumbles down
      g.pieces.push({ x: d.x, y, w: d.w, h: g.bh, vx: off > 0 ? 120 : -120, vy: -100, rot: 0, vr: off > 0 ? 3 : -3, name: d.name, tex: d.tex });
      g.sfx.crumble(); g.fx.shake(14, 0.4);
      g.endMsg = `${g.floors} floors high`;
      return g.over('fell');
    }
    // Break off the overhang
    const keepX = off > 0 ? d.x : top.x;
    const cutX = off > 0 ? top.x + top.w : d.x;
    g.pieces.push({ x: cutX, y, w: Math.abs(off), h: g.bh, vx: off > 0 ? 90 : -90, vy: -60, rot: 0, vr: off > 0 ? 2.5 : -2.5, tex: d.tex });
    d.x = keepX; d.w = overlap;
    g.sfx.crack(); g.fx.shake(4);
    g.fx.burst(off > 0 ? top.x + top.w : top.x, y + g.bh * 0.5, { n: 10, colors: ['#cdb58c', '#a48b62'], shape: 'shard', speed: 160 });
    g.add(10);
  }
  g.tower.push({ x: d.x, w: d.w, name: d.name, tex: d.tex });
  g.floors++;
  hud(g);
  nextBlock(g);
}

function hud(g) {
  const n = g.tower[g.tower.length - 1].name;
  g.info(`<span class="chip">Floor ${g.floors}</span><span class="chip lang">“${n[0]}” · ${n[1]}</span>`);
}

// ---------- drawing ----------
function draw(g, c) {
  const { W, H } = g;
  const height = g.floors;
  // The sky darkens as the tower climbs toward the heavens
  const k = Math.min(1, height / 60);
  const top = mixColor('#6fa6d6', '#120d2a', k), mid = mixColor('#f1d6a4', '#4b2f5e', k);
  const sky = c.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, top); sky.addColorStop(1, mid);
  c.fillStyle = sky; c.fillRect(0, 0, W, H);
  if (k > 0.3) { c.fillStyle = '#fff'; for (const s of g.stars) { c.globalAlpha = (k - 0.3) * s.r * 1.4; c.fillRect(s.x * W, s.y * H * 0.8, 1.6, 1.6); } c.globalAlpha = 1; }
  // Clouds slip past as you rise
  for (const cl of g.clouds) {
    const y = ((cl.y * H * 1.6 + g.camY * 0.5) % (H * 1.6)) - H * 0.3;
    cl.x += 6 * cl.s * 0.016; if (cl.x > W + 120) cl.x = -120;
    cloud(c, cl.x, y, 50 * cl.s, k);
  }
  // The plain of Shinar
  const gy = g.groundY + g.camY;
  if (gy < H + 10) {
    c.fillStyle = '#9b7f55'; c.beginPath(); c.moveTo(0, gy + 6); for (let x = 0; x <= W; x += 24) c.lineTo(x, gy - 4 - Math.sin(x * 0.03) * 5); c.lineTo(W, H); c.lineTo(0, H); c.fill();
    c.fillStyle = pattern(c, 'sand'); c.fillRect(0, gy, W, H - gy);
    c.fillStyle = 'rgba(60,35,10,0.35)'; c.fillRect(0, gy, W, H - gy);
  }
  // The tower
  g.tower.forEach((b, i) => { const y = topY(g, i); if (y < H + g.bh && y > -g.bh * 2) brick(g, c, b.x, y, b.w, g.bh, b, i); });
  if (g.cur) {
    const y = topY(g, g.tower.length) - g.bh * 2.2;
    // The rope it hangs from
    c.strokeStyle = 'rgba(70,45,20,0.8)'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(g.cur.x + g.cur.w / 2, 0); c.lineTo(g.cur.x + g.cur.w / 2, y); c.stroke();
    brick(g, c, g.cur.x, y, g.cur.w, g.bh, g.cur, g.tower.length);
    // Guide shadow
    const ty = topY(g, g.tower.length);
    c.fillStyle = 'rgba(255,255,255,0.12)'; c.fillRect(g.cur.x, ty, g.cur.w, g.bh);
  }
  if (g.drop) brick(g, c, g.drop.x, topY(g, g.tower.length) + g.drop.y, g.drop.w, g.bh, g.drop, g.tower.length);
  for (const p of g.pieces) { c.save(); c.translate(p.x + p.w / 2, p.y + p.h / 2); c.rotate(p.rot); brick(g, c, -p.w / 2, -p.h / 2, p.w, p.h, p, 0, true); c.restore(); }
  vignette(c, W, H, 0.4);
}

function brick(g, c, x, y, w, h, b, i, plain) {
  c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(x + 3, y + 3, w, h);
  c.fillStyle = pattern(c, b.tex || 'sand'); c.fillRect(x, y, w, h);
  const sh = c.createLinearGradient(0, y, 0, y + h);
  sh.addColorStop(0, 'rgba(255,250,235,0.35)'); sh.addColorStop(0.5, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(60,35,10,0.35)');
  c.fillStyle = sh; c.fillRect(x, y, w, h);
  c.fillStyle = 'rgba(255,245,220,0.5)'; c.fillRect(x, y, w, 1.5);
  c.fillStyle = 'rgba(50,30,10,0.45)'; c.fillRect(x, y + h - 1.5, w, 1.5);
  // Gold band every fifth floor, like a ziggurat terrace
  if (i % 5 === 4) { c.fillStyle = gold(c, x, y, x + w, y); c.fillRect(x, y + h - 4, w, 3); }
  if (!plain && b.name && w > 34) {
    c.save();
    c.beginPath(); c.rect(x, y, w, h); c.clip();
    c.font = `700 ${Math.round(h * 0.5)}px "Cinzel", "Noto Sans", serif`;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = 'rgba(255,250,235,0.55)'; c.fillText(b.name[0], x + w / 2, y + h / 2 + 1.2, w - 8);
    c.fillStyle = 'rgba(60,38,16,0.85)'; c.fillText(b.name[0], x + w / 2, y + h / 2, w - 8);
    c.restore();
  }
}

function cloud(c, x, y, r, night) {
  c.fillStyle = `rgba(255,255,255,${0.75 - night * 0.55})`;
  c.beginPath(); c.arc(x, y, r * 0.6, 0, 7); c.arc(x + r * 0.6, y - r * 0.2, r * 0.7, 0, 7); c.arc(x + r * 1.3, y, r * 0.55, 0, 7); c.fill();
}
function mixColor(a, b, t) {
  const p = s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16));
  const A = p(a), B = p(b);
  return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(',')})`;
}

def.endText = g => g.endMsg || 'The tower stands';
def.thumb = g => { const b = g.tower[0]; for (let i = 1; i < 10; i++) g.tower.push({ x: b.x + i * 3 + (i % 2 ? 5 : -4), w: b.w - i * 6, name: NAMES[i], tex: i % 3 === 2 ? 'marble' : 'sand' }); g.floors = 9; g.camY = 4 * g.bh; nextBlock(g); g.cur.x = g.W * 0.3; };
export function start(ctx) { return runGame(def, ctx); }
export { def };
export const BOT = { typical: 520, spread: 320 };
