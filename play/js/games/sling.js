// David's Sling — pull back, aim and fling stones at the Philistine forts in the Valley of Elah.
// Break the timber and stone, bring down every bronze helmet, and each helmet uncovers more of a verse.
import { runGame } from './shell.js';
import { pattern, rr, scroll, letters, wrap, vignette, gold } from '../engine/art.js';

const VERSES = [
  ['1 Samuel 17:45', 'I come to thee in the name of the LORD of hosts'],
  ['1 Samuel 17:47', 'The battle is the LORD\'s, and he will give you into our hands'],
  ['Psalm 18:2', 'The LORD is my rock, and my fortress, and my deliverer'],
  ['Psalm 144:1', 'Blessed be the LORD my strength, which teacheth my hands to war'],
  ['Psalm 27:1', 'The LORD is the strength of my life; of whom shall I be afraid?'],
];
const G = 900, STONE_R = 11, MAX_PULL = 115;
const SLING = { x: 110, y: 120 };
const PTS = { wood: 20, stone: 40, helmet: 500 };
const LEVELS = 3, STONES = 4;

// ---------- forts ----------
function buildFort(level, rnd, worldW) {
  const blocks = [];
  const add = (x, y, w, h, kind) => blocks.push({ x, y, w, h, kind, hp: kind === 'stone' ? 130 : kind === 'wood' ? 70 : 25, max: 0, vy: 0, falling: false });
  const towers = level === 0 ? 2 : 3;
  const from = worldW * 0.5, span = (worldW - 30 - from) / towers;
  for (let t = 0; t < towers; t++) {
    const cx = from + span * t + span / 2;
    const floors = 1 + Math.min(2, level) + (rnd() < 0.4 ? 1 : 0) - (t === 0 && level === 0 ? 1 : 0);
    let y = 0;
    const width = Math.min(span - 26, 84 + Math.round(rnd() * 20));
    for (let f = 0; f < Math.max(1, floors); f++) {
      const ph = 64 + Math.round(rnd() * 18);
      const pk = rnd() < 0.35 + level * 0.15 ? 'stone' : 'wood';
      add(cx - width / 2, y, 20, ph, pk);
      add(cx + width / 2 - 20, y, 20, ph, pk);
      if (f === 0 || rnd() < 0.5) add(cx - 14, y, 28, 28, 'helmet');
      y += ph;
      add(cx - width / 2 - 8, y, width + 16, 18, rnd() < 0.5 ? 'stone' : 'wood');
      y += 18;
    }
    add(cx - 14, y, 28, 28, 'helmet');
  }
  blocks.forEach(b => { b.max = b.hp; });
  return blocks;
}

const def = {
  id: 'sling', title: "David's Sling", duration: 150,
  howTo: ['Drag back from the sling to aim, then let go.', 'Knock down every bronze helmet before your stones run out.', 'Each helmet uncovers more of the verse.'],
  verse: null,
  init(g) {
    g.verse = VERSES[Math.floor(g.rnd() * VERSES.length)];
    g.words = g.verse[1].split(' ');
    g.shown = 0;
    g.level = 0;
    // Portrait phones get a narrower valley, so the forts are big enough to aim at.
    g.worldW = g.W < g.H ? 660 : 1040;
    // A full pull reaches a little past the far fort.
    g.power = Math.sqrt(1.15 * g.worldW * G) / MAX_PULL;
    layout(g);
    startLevel(g);
  },
  resize: layout,
  update(g, dt) {
    const steps = 4, h = dt / steps;
    for (let s = 0; s < steps; s++) stepWorld(g, h);
    // Dust from the forts settles; the next stone is loaded when the last one stops.
    if (g.stone && (g.stone.dead || g.stone.x > g.worldW + 120 || g.stone.x < -100 || g.stone.t > 6)) {
      g.stone = null;
      afterShot(g);
    }
  },
  draw,
  down(g, p) {
    if (g.stone || g.left <= 0 || g.between) return;
    const w = toWorld(g, p.x, p.y);
    if (Math.hypot(w.x - SLING.x, w.y - SLING.y) < 200 || p.x < g.W * 0.55) { g.aim = { x: SLING.x, y: SLING.y }; aimTo(g, w); g.sfx.click(); }
  },
  move(g, p) { if (g.aim) aimTo(g, toWorld(g, p.x, p.y)); },
  up(g) {
    if (!g.aim) return;
    const dx = SLING.x - g.aim.x, dy = SLING.y - g.aim.y;
    const pull = Math.hypot(dx, dy);
    g.aim = null;
    if (pull < 18) return;
    g.stone = { x: SLING.x, y: SLING.y, vx: dx * g.power, vy: dy * g.power, t: 0, dead: false, trail: [] };
    g.left--;
    g.sfx.whoosh(); g.buzz(15);
    hudInfo(g);
  },
};

function layout(g) {
  const ww = g.worldW || 1040;
  const k = Math.min(g.W / ww, (g.H * 0.62) / 520);
  g.k = k;
  g.ox = (g.W - ww * k) / 2 + 10 * k;
  g.gy = g.H * 0.86;
}
const sx = (g, x) => g.ox + x * g.k;
const sy = (g, y) => g.gy - y * g.k;
const toWorld = (g, x, y) => ({ x: (x - g.ox) / g.k, y: (g.gy - y) / g.k });

function aimTo(g, w) {
  let dx = w.x - SLING.x, dy = w.y - SLING.y;
  const d = Math.hypot(dx, dy);
  if (d > MAX_PULL) { dx *= MAX_PULL / d; dy *= MAX_PULL / d; }
  g.aim = { x: SLING.x + dx, y: SLING.y + dy };
}

function startLevel(g) {
  g.blocks = buildFort(g.level, g.rnd, g.worldW);
  g.left = STONES;
  g.stone = null;
  g.between = false;
  hudInfo(g);
}
function hudInfo(g) {
  g.info(`<span class="chip">Fort ${g.level + 1}/${LEVELS}</span><span class="chip">${'●'.repeat(g.left)}${'○'.repeat(STONES - g.left)} stones</span>`);
}

function helmetsLeft(g) { return g.blocks.filter(b => b.kind === 'helmet').length; }

function afterShot(g) {
  if (g.ended) return;
  if (!helmetsLeft(g)) {
    const bonus = g.left * 300;
    if (bonus) g.add(bonus, g.W / 2, g.H * 0.45, '#bff3c0');
    g.fx.text(g.level + 1 < LEVELS ? 'Fort fallen!' : 'Victory!', g.W / 2, g.H * 0.36, { size: 38, life: 1.6 });
    g.sfx.great();
    g.between = true;
    setTimeout(() => {
      if (g.ended) return;
      g.level++;
      if (g.level >= LEVELS) return g.over('won');
      startLevel(g);
    }, 1500);
  } else if (g.left <= 0) g.over('stones');
}

function revealWords(g) {
  // Spread the verse over all helmets of all forts (about 3 helmets per fort).
  const per = Math.max(1, Math.ceil(g.words.length / 8));
  g.shown = Math.min(g.words.length, g.shown + per);
}

function breakBlock(g, b, vx = 0, vy = 0) {
  b.dead = true;
  const x = sx(g, b.x + b.w / 2), y = sy(g, b.y + b.h / 2);
  const colors = b.kind === 'wood' ? ['#8a5a2b', '#5e3a17', '#b07a43'] : b.kind === 'stone' ? ['#cdb58c', '#a48b62', '#e3d2b0'] : ['#e0a94a', '#b5792a', '#c33'];
  g.fx.burst(x, y, { n: b.kind === 'helmet' ? 24 : 14, colors, shape: 'shard', speed: 260 + Math.hypot(vx, vy) * 0.2 * g.k, size: 5 * Math.max(0.6, g.k * 1.4) });
  g.add(PTS[b.kind], x, y - 10);
  if (b.kind === 'helmet') { revealWords(g); g.sfx.coin(); g.fx.shake(6); } else b.kind === 'stone' ? g.sfx.crumble() : g.sfx.crack();
  g.blocks = g.blocks.filter(o => o !== b);
}

function supported(g, b) {
  if (b.y <= 0.5) return true;
  return g.blocks.some(a => a !== b && !a.falling && Math.abs(a.y + a.h - b.y) < 1.5 && a.x < b.x + b.w - 2 && a.x + a.w > b.x + 2);
}

function stepWorld(g, dt) {
  // Falling blocks
  for (const b of g.blocks.slice()) {
    if (!b.falling && !supported(g, b)) { b.falling = true; b.vy = 0; }
    if (!b.falling) continue;
    b.vy -= G * dt;
    let ny = b.y + b.vy * dt;
    // Land on the ground or a block below
    let floor = 0;
    for (const a of g.blocks) if (a !== b && !a.falling && a.x < b.x + b.w - 2 && a.x + a.w > b.x + 2 && a.y + a.h <= b.y + 0.5) floor = Math.max(floor, a.y + a.h);
    if (ny <= floor) {
      const speed = -b.vy;
      b.y = floor; b.vy = 0; b.falling = false;
      if (speed > 330 || (b.kind === 'helmet' && floor === 0)) breakBlock(g, b, 0, speed);
      else if (speed > 120) { b.hp -= speed * 0.3; g.sfx.thud(); if (b.hp <= 0) breakBlock(g, b); }
    } else b.y = ny;
  }
  // The stone
  const s = g.stone;
  if (!s || s.dead) return;
  s.t += dt;
  s.vy -= G * dt;
  s.x += s.vx * dt; s.y += s.vy * dt;
  if (g.q.ambient) { s.trail.push({ x: s.x, y: s.y }); if (s.trail.length > 14) s.trail.shift(); }
  if (s.y <= STONE_R) {
    s.y = STONE_R;
    if (Math.abs(s.vy) > 120) { g.sfx.thud(); g.fx.burst(sx(g, s.x), sy(g, 0), { n: 8, colors: ['#cdb58c', '#e9dcc0'], speed: 140, grav: 400 }); }
    s.vy = -s.vy * 0.3; s.vx *= 0.7;
    if (Math.abs(s.vx) < 30) s.dead = true;
  }
  for (const b of g.blocks) {
    const cx = Math.max(b.x, Math.min(s.x, b.x + b.w)), cy = Math.max(b.y, Math.min(s.y, b.y + b.h));
    const dx = s.x - cx, dy = s.y - cy, d2 = dx * dx + dy * dy;
    if (d2 > STONE_R * STONE_R) continue;
    const speed = Math.hypot(s.vx, s.vy);
    const dmg = speed * (b.kind === 'helmet' ? 1 : 0.22);
    b.hp -= dmg;
    g.fx.shake(Math.min(10, speed / 90));
    if (b.hp <= 0) {
      breakBlock(g, b, s.vx, s.vy);
      s.vx *= 0.62; s.vy *= 0.62; // it ploughs on, slower
    } else {
      g.sfx.thud();
      // Bounce off the nearest face
      if (Math.abs(dx) > Math.abs(dy)) { s.vx = -s.vx * 0.35; s.x = cx + Math.sign(dx || -1) * (STONE_R + 0.5); }
      else { s.vy = -s.vy * 0.35; s.y = cy + Math.sign(dy || 1) * (STONE_R + 0.5); }
      s.vx *= 0.8;
    }
    break;
  }
}

// ---------- drawing ----------
function draw(g, c) {
  const { W, H } = g;
  // Sky over the Valley of Elah
  const sky = c.createLinearGradient(0, 0, 0, g.gy);
  sky.addColorStop(0, '#7fa9c9'); sky.addColorStop(0.55, '#e9d3a6'); sky.addColorStop(1, '#f3c98a');
  c.fillStyle = sky; c.fillRect(0, 0, W, H);
  // Sun
  const sun = c.createRadialGradient(W * 0.78, g.gy - 260 * g.k, 4, W * 0.78, g.gy - 260 * g.k, 160 * g.k + 40);
  sun.addColorStop(0, 'rgba(255,246,210,0.95)'); sun.addColorStop(0.2, 'rgba(255,226,150,0.5)'); sun.addColorStop(1, 'rgba(255,220,150,0)');
  c.fillStyle = sun; c.fillRect(0, 0, W, H);
  // Hills, far to near
  hills(c, W, g.gy - 120 * g.k, 70 * g.k, '#b9a98f', 0.003, 1);
  hills(c, W, g.gy - 60 * g.k, 50 * g.k, '#a48d68', 0.006, 2);
  hills(c, W, g.gy - 20 * g.k, 30 * g.k, '#8f7650', 0.011, 3);
  // Ground
  c.fillStyle = pattern(c, 'sand'); c.fillRect(0, g.gy, W, H - g.gy);
  const gshade = c.createLinearGradient(0, g.gy, 0, H);
  gshade.addColorStop(0, 'rgba(255,240,200,0.25)'); gshade.addColorStop(1, 'rgba(60,35,10,0.45)');
  c.fillStyle = gshade; c.fillRect(0, g.gy, W, H - g.gy);
  c.fillStyle = 'rgba(70,45,15,0.5)'; c.fillRect(0, g.gy - 1, W, 2);

  // Forts
  for (const b of g.blocks) drawBlock(g, c, b);

  // David and the sling
  drawDavid(g, c);
  const s = g.stone;
  if (s) {
    if (s.trail.length) { c.fillStyle = 'rgba(255,255,255,0.5)'; s.trail.forEach((p, i) => { c.globalAlpha = i / s.trail.length * 0.5; c.beginPath(); c.arc(sx(g, p.x), sy(g, p.y), STONE_R * g.k * 0.5, 0, 7); c.fill(); }); c.globalAlpha = 1; }
    drawStone(c, sx(g, s.x), sy(g, s.y), STONE_R * g.k);
  }
  // Verse scroll
  verseBanner(g, c);
  vignette(c, W, H, 0.35);
}

function hills(c, W, y, amp, color, f, seed) {
  c.fillStyle = color;
  c.beginPath(); c.moveTo(0, y + amp);
  for (let x = 0; x <= W + 10; x += 10) c.lineTo(x, y + Math.sin(x * f + seed * 2) * amp * 0.5 + Math.sin(x * f * 2.3 + seed) * amp * 0.25);
  c.lineTo(W, y + amp * 4); c.lineTo(0, y + amp * 4); c.closePath(); c.fill();
}

function drawBlock(g, c, b) {
  const x = sx(g, b.x), y = sy(g, b.y + b.h), w = b.w * g.k, h = b.h * g.k;
  c.save();
  if (b.kind === 'helmet') {
    const cx = x + w / 2, by = y + h;
    // Bronze helmet with a red horsehair crest
    c.fillStyle = 'rgba(0,0,0,0.25)'; c.beginPath(); c.ellipse(cx, by, w * 0.55, h * 0.1, 0, 0, 7); c.fill();
    c.fillStyle = '#b3262a'; c.beginPath(); c.ellipse(cx, by - h * 0.82, w * 0.18, h * 0.35, 0, 0, 7); c.fill();
    const br = c.createLinearGradient(cx - w / 2, 0, cx + w / 2, 0);
    br.addColorStop(0, '#6b3f12'); br.addColorStop(0.35, '#f2c86e'); br.addColorStop(0.6, '#c98a33'); br.addColorStop(1, '#5a3410');
    c.fillStyle = br; c.beginPath(); c.arc(cx, by - h * 0.25, w * 0.5, Math.PI, 0); c.lineTo(cx + w * 0.5, by); c.lineTo(cx - w * 0.5, by); c.closePath(); c.fill();
    c.fillStyle = 'rgba(40,20,5,0.8)'; c.fillRect(cx - w * 0.32, by - h * 0.3, w * 0.64, h * 0.12);
    if (b.hp < b.max) { c.strokeStyle = 'rgba(40,20,5,0.8)'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(cx - 4, by - h * 0.6); c.lineTo(cx + 2, by - h * 0.4); c.stroke(); }
  } else {
    c.fillStyle = 'rgba(0,0,0,0.22)'; c.fillRect(x + 3, y + 3, w, h);
    if (b.kind === 'wood') {
      const wg = b.w > b.h ? c.createLinearGradient(0, y, 0, y + h) : c.createLinearGradient(x, 0, x + w, 0);
      wg.addColorStop(0, '#9a6a37'); wg.addColorStop(0.5, '#c08a50'); wg.addColorStop(1, '#6e4520');
      c.fillStyle = wg; c.fillRect(x, y, w, h);
      c.strokeStyle = 'rgba(60,35,12,0.45)'; c.lineWidth = 1;
      for (let i = 1; i < 4; i++) { c.beginPath(); if (b.w > b.h) { c.moveTo(x, y + h * i / 4); c.lineTo(x + w, y + h * i / 4 + 1); } else { c.moveTo(x + w * i / 4, y); c.lineTo(x + w * i / 4 + 1, y + h); } c.stroke(); }
    } else {
      c.fillStyle = pattern(c, 'sand'); c.fillRect(x, y, w, h);
      c.fillStyle = 'rgba(255,245,220,0.35)'; c.fillRect(x, y, w, 2); c.fillRect(x, y, 2, h);
      c.fillStyle = 'rgba(70,45,15,0.35)'; c.fillRect(x, y + h - 2, w, 2); c.fillRect(x + w - 2, y, 2, h);
    }
    // Cracks as it weakens
    const dmg = 1 - b.hp / b.max;
    if (dmg > 0.2) {
      c.strokeStyle = 'rgba(30,18,6,0.75)'; c.lineWidth = 1.3;
      c.beginPath(); c.moveTo(x + w * 0.3, y); c.lineTo(x + w * 0.55, y + h * 0.45); c.lineTo(x + w * 0.4, y + h * Math.min(1, dmg * 1.3)); c.stroke();
    }
  }
  c.restore();
}

function drawStone(c, x, y, r) {
  const sg = c.createRadialGradient(x - r * 0.4, y - r * 0.4, r * 0.1, x, y, r);
  sg.addColorStop(0, '#f2efe8'); sg.addColorStop(0.5, '#9d968b'); sg.addColorStop(1, '#4a453e');
  c.fillStyle = sg; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
}

function drawDavid(g, c) {
  const k = g.k;
  const fx = sx(g, SLING.x), fy = sy(g, SLING.y);
  const base = sy(g, 0);
  // Forked staff
  c.lineCap = 'round';
  c.strokeStyle = '#5b3716'; c.lineWidth = 9 * k;
  c.beginPath(); c.moveTo(fx, base); c.lineTo(fx, fy + 30 * k); c.stroke();
  c.lineWidth = 7 * k;
  c.beginPath(); c.moveTo(fx, fy + 32 * k); c.lineTo(fx - 16 * k, fy - 6 * k); c.moveTo(fx, fy + 32 * k); c.lineTo(fx + 16 * k, fy - 6 * k); c.stroke();
  // Bands and the leather pouch
  const a = g.aim ? { x: sx(g, g.aim.x), y: sy(g, g.aim.y) } : { x: fx, y: fy };
  c.strokeStyle = '#3b2412'; c.lineWidth = 3.5 * k;
  c.beginPath(); c.moveTo(fx - 16 * k, fy - 6 * k); c.lineTo(a.x, a.y); c.lineTo(fx + 16 * k, fy - 6 * k); c.stroke();
  if (g.aim) {
    // Where the stone will fly (the first part of the path)
    const vx = (SLING.x - g.aim.x) * g.power, vy = (SLING.y - g.aim.y) * g.power;
    c.fillStyle = 'rgba(255,255,255,0.85)';
    for (let i = 1; i <= 9; i++) {
      const t = i * 0.055;
      const px = SLING.x + vx * t, py = SLING.y + vy * t - 0.5 * G * t * t;
      c.globalAlpha = 1 - i / 11;
      c.beginPath(); c.arc(sx(g, px), sy(g, py), (4 - i * 0.25) * Math.max(0.7, k * 1.4), 0, 7); c.fill();
    }
    c.globalAlpha = 1;
  }
  if (!g.stone && g.left > 0 && !g.between) drawStone(c, a.x, a.y, STONE_R * k);
  // David
  const dx = fx - 60 * k;
  c.fillStyle = 'rgba(0,0,0,0.25)'; c.beginPath(); c.ellipse(dx, base, 22 * k, 5 * k, 0, 0, 7); c.fill();
  c.fillStyle = '#e8dcc0'; c.beginPath(); c.moveTo(dx - 16 * k, base - 4 * k); c.lineTo(dx - 11 * k, base - 62 * k); c.lineTo(dx + 11 * k, base - 62 * k); c.lineTo(dx + 16 * k, base - 4 * k); c.closePath(); c.fill();
  c.fillStyle = '#2f5d8a'; c.fillRect(dx - 13 * k, base - 40 * k, 26 * k, 6 * k);
  c.strokeStyle = '#a5723f'; c.lineWidth = 6 * k;
  const hx = g.aim ? a.x : fx - 10 * k, hy = g.aim ? a.y : fy + 10 * k;
  c.beginPath(); c.moveTo(dx + 6 * k, base - 56 * k); c.lineTo((dx + hx) / 2 + 4 * k, (base - 56 * k + hy) / 2); c.lineTo(hx, hy); c.stroke();
  c.fillStyle = '#b07d4a'; c.beginPath(); c.arc(dx, base - 74 * k, 11 * k, 0, 7); c.fill();
  c.fillStyle = '#4a2a12'; c.beginPath(); c.arc(dx - 1 * k, base - 79 * k, 11 * k, Math.PI * 1.05, Math.PI * 1.95); c.fill();
}

function verseBanner(g, c) {
  const W = g.W, w = Math.min(W - 40, 560), x = (W - w) / 2, y = 112;
  c.font = `italic 18px "IM Fell English", serif`;
  const text = g.words.map((wd, i) => (i < g.shown ? wd : '·'.repeat(Math.max(2, Math.min(5, wd.length))))).join(' ');
  const lines = wrap(c, text, w - 70);
  const h = 30 + lines.length * 22;
  scroll(c, x, y, w, h);
  c.fillStyle = '#3b2410'; c.textAlign = 'center'; c.textBaseline = 'middle';
  lines.forEach((l, i) => c.fillText(l, W / 2, y + 22 + i * 22));
  c.font = `700 11px "Cinzel", serif`; c.fillStyle = 'rgba(80,50,20,0.8)';
  c.fillText(g.shown >= g.words.length ? g.verse[0] : 'Bring down the helmets to read the verse', W / 2, y + h - 9);
}

def.thumbView = { W: 760, H: 700, x: 130, y: 60, w: 620, h: 640 };
export function start(ctx) { return runGame(def, ctx); }
export { def };
export const BOT = { typical: 2600, spread: 1400 };
