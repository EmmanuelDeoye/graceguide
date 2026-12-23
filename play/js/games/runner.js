// Red Sea Run — race down the dry path between the walls of water. Swipe to change lane, swipe up
// to leap rocks, dodge the broken chariots, gather manna, and catch the right letters to spell
// the words of the verse.
import { runGame } from './shell.js';
import { pattern, scroll, vignette } from '../engine/art.js';

const VERSES = [
  ['Exodus 14:14', 'The LORD shall fight for you, and ye shall hold your peace.', ['FIGHT', 'PEACE', 'LORD', 'HOLD']],
  ['Exodus 15:2', 'The LORD is my strength and song, and he is become my salvation.', ['STRENGTH', 'SONG', 'SALVATION']],
  ['Exodus 14:13', 'Fear ye not, stand still, and see the salvation of the LORD.', ['FEAR', 'STAND', 'STILL', 'SALVATION']],
  ['Isaiah 43:2', 'When thou passest through the waters, I will be with thee.', ['WATERS', 'THROUGH', 'WITH']],
];
const ALPHA = 'ABCDEFGHIJKLMNOPRSTUVWY';
const FAR = 60, PZ = 1.6;

const def = {
  id: 'runner', title: 'Red Sea Run', duration: 120, lives: 3,
  howTo: ['Swipe left or right to change lane. Swipe up (or tap) to leap.', 'Leap over rocks; dodge the broken chariots.', 'Catch the glowing letters in order to spell the word. Manna adds points.'],
  init(g) {
    const v = VERSES[Math.floor(g.rnd() * VERSES.length)];
    g.verse = [v[0], v[1]];
    g.targets = v[2].slice();
    g.wordIdx = 0; g.letterIdx = 0;
    g.objs = [];
    g.lane = 0; g.px = 0; g.jump = 0; g.jv = 0;
    g.speed = 13; g.dist = 0; g.spawnAt = 8; g.distPts = 0;
    g.inv = 0; g.scroll = 0;
    g.fish = Array.from({ length: 10 }, () => ({ side: g.rnd() < 0.5 ? -1 : 1, y: g.rnd(), x: g.rnd(), s: 0.5 + g.rnd(), v: 0.02 + g.rnd() * 0.05 }));
    layout(g);
    hud(g);
  },
  resize: layout,
  idle(g, dt) { g.scroll += dt * 4; },
  update(g, dt) {
    g.speed = Math.min(30, 13 + g.t * 0.14);
    const d = g.speed * dt;
    g.dist += d; g.scroll += d;
    g.distPts += d;
    if (g.distPts >= 20) { g.distPts -= 20; g.add(10); }
    g.inv = Math.max(0, g.inv - dt);
    // Lane slide and leap
    g.px += (g.lane - g.px) * Math.min(1, dt * 14);
    if (g.jump > 0 || g.jv > 0) { g.jv -= 26 * dt; g.jump = Math.max(0, g.jump + g.jv * dt); if (g.jump === 0) g.jv = 0; }
    // Spawn rows
    g.spawnAt -= d;
    if (g.spawnAt <= 0) { spawnRow(g); g.spawnAt = 7 + g.rnd() * 6 - Math.min(3, g.t * 0.02); }
    for (const o of g.objs) o.z -= d;
    for (const o of g.objs) if (!o.done && Math.abs(o.z - PZ) < 0.7 && o.lane === g.lane) collide(g, o);
    g.objs = g.objs.filter(o => o.z > -3 && !o.gone);
    for (const f of g.fish) { f.x += f.v * dt * f.side; if (f.x > 1.1) f.x = -0.1; if (f.x < -0.1) f.x = 1.1; }
  },
  draw,
  down(g, p) { g.touch = { x: p.x, y: p.y, t: g.t }; },
  up(g, p) {
    const t = g.touch; g.touch = null;
    if (!t) return;
    const dx = p.x - t.x, dy = p.y - t.y;
    if (Math.abs(dx) > 28 && Math.abs(dx) > Math.abs(dy)) move(g, Math.sign(dx));
    else if (dy < -24 || (Math.abs(dx) < 12 && Math.abs(dy) < 12)) leap(g);
  },
  key(g, k) {
    if (k === 'ArrowLeft' || k === 'a') move(g, -1);
    else if (k === 'ArrowRight' || k === 'd') move(g, 1);
    else if (k === 'ArrowUp' || k === ' ' || k === 'w') leap(g);
    else return false;
  },
};

function move(g, dir) { const n = Math.max(-1, Math.min(1, g.lane + dir)); if (n !== g.lane) { g.lane = n; g.sfx.whoosh(); } }
function leap(g) { if (g.jump === 0) { g.jv = 9.5; g.jump = 0.001; g.sfx.click(); } }

function need(g) { const w = g.targets[g.wordIdx % g.targets.length]; return { word: w, letter: w[g.letterIdx] }; }
function hud(g) {
  const { word } = need(g);
  const done = word.slice(0, g.letterIdx), rest = word.slice(g.letterIdx);
  g.info(`<span class="spell"><b>${done}</b><i>${rest}</i></span>`);
}

function spawnRow(g) {
  const lanes = [-1, 0, 1].sort(() => g.rnd() - 0.5);
  const roll = g.rnd();
  const z = FAR;
  if (roll < 0.42) {
    // One or two obstacles, never all three lanes
    const n = g.t > 25 && g.rnd() < 0.45 ? 2 : 1;
    for (let i = 0; i < n; i++) g.objs.push({ z, lane: lanes[i], type: g.rnd() < 0.5 ? 'rock' : 'chariot' });
    if (g.rnd() < 0.6) g.objs.push({ z, lane: lanes[2], type: 'letter', ch: letterFor(g) });
  } else if (roll < 0.75) {
    g.objs.push({ z, lane: lanes[0], type: 'letter', ch: letterFor(g) });
    if (g.rnd() < 0.5) g.objs.push({ z, lane: lanes[1], type: 'letter', ch: letterFor(g, true) });
  } else {
    // A line of manna
    const lane = lanes[0];
    for (let i = 0; i < 5; i++) g.objs.push({ z: z + i * 1.6, lane, type: 'manna' });
  }
}
function letterFor(g, decoy) {
  const { letter } = need(g);
  if (!decoy && g.rnd() < 0.68) return letter;
  let c; do { c = ALPHA[Math.floor(g.rnd() * ALPHA.length)]; } while (c === letter);
  return c;
}

function collide(g, o) {
  const P = project(g, PZ, g.lane);
  if (o.type === 'manna') { o.gone = true; g.add(5); g.sfx.coin(); g.fx.burst(P.x, P.y - 40, { n: 6, color: '#fff8e0', speed: 120, grav: 200, size: 3 }); return; }
  if (o.type === 'letter') {
    if (g.jump > 1.2) return;
    o.gone = true;
    const { word, letter } = need(g);
    if (o.ch === letter) {
      g.letterIdx++;
      g.sfx.good();
      g.add(40, P.x, P.y - 90);
      if (g.letterIdx >= word.length) {
        g.add(250, g.W / 2, g.H * 0.35, '#bff3c0');
        g.fx.text(word + '!', g.W / 2, g.H * 0.28, { size: 40, life: 1.4 });
        g.sfx.great();
        g.fx.burst(g.W / 2, g.H * 0.3, { n: 30, colors: ['#ffe39a', '#fff', '#9fe0ff'], speed: 300 });
        g.wordIdx++; g.letterIdx = 0;
      }
    } else { g.sfx.bad(); g.fx.text('✕', P.x, P.y - 80, { color: '#ff9a8a' }); }
    hud(g);
    return;
  }
  // Obstacles
  if (g.inv > 0) return;
  if (o.type === 'rock' && g.jump > 0.6) { o.done = true; g.add(15, P.x, P.y - 110, '#cfe9ff'); return; }
  o.done = true;
  g.inv = 1.2;
  g.sfx.crack();
  g.fx.burst(P.x, P.y - 30, { n: 18, colors: ['#8d7b62', '#c9b48e', '#5b4a35'], shape: 'shard', speed: 260 });
  g.hit();
}

// ---------- projection ----------
function layout(g) {
  g.hy = g.H * 0.36;
  g.by = g.H * 0.97;
  g.rw = Math.min(g.W * 0.92, 560);
}
function persp(g, z) { return 1 / (1 + Math.max(-0.9, z) / 5); }
function project(g, z, lane) {
  const p = persp(g, z);
  const y = g.hy + (g.by - g.hy) * p * 0.86;
  return { x: g.W / 2 + lane * (g.rw / 3) * p, y, p };
}

// ---------- drawing ----------
function draw(g, c) {
  const { W, H } = g;
  // Dawn sky
  const sky = c.createLinearGradient(0, 0, 0, g.hy);
  sky.addColorStop(0, '#2c3d63'); sky.addColorStop(0.6, '#c98f74'); sky.addColorStop(1, '#f3cf98');
  c.fillStyle = sky; c.fillRect(0, 0, W, g.hy + 2);
  // The far shore
  c.fillStyle = '#6d5a48'; c.beginPath(); c.moveTo(0, g.hy); for (let x = 0; x <= W; x += 20) c.lineTo(x, g.hy - 8 - Math.sin(x * 0.02) * 6 - Math.sin(x * 0.007) * 10); c.lineTo(W, g.hy + 2); c.lineTo(0, g.hy + 2); c.fill();

  // Seabed
  const far = project(g, FAR, 0), near = { y: H };
  const edge = z => { const p = persp(g, z); return { l: W / 2 - (g.rw / 2) * p * 1.08, r: W / 2 + (g.rw / 2) * p * 1.08, y: g.hy + (g.by - g.hy) * p * 0.86 }; };
  const eF = edge(FAR), eN = edge(-1.5);
  c.fillStyle = pattern(c, 'sand');
  c.beginPath(); c.moveTo(eF.l, eF.y); c.lineTo(eF.r, eF.y); c.lineTo(eN.r + 200, H); c.lineTo(eN.l - 200, H); c.closePath(); c.fill();
  const wet = c.createLinearGradient(0, eF.y, 0, H);
  wet.addColorStop(0, 'rgba(70,90,110,0.55)'); wet.addColorStop(0.5, 'rgba(120,100,70,0.15)'); wet.addColorStop(1, 'rgba(40,25,10,0.35)');
  c.fillStyle = wet; c.fill();
  // Ripples in the wet sand rushing by
  c.strokeStyle = 'rgba(255,240,210,0.22)';
  for (let i = 0; i < 16; i++) {
    const z = ((i * 4 - g.scroll) % 64 + 64) % 64 - 2;
    const e = edge(z);
    c.lineWidth = Math.max(0.5, 2.5 * persp(g, z));
    c.beginPath(); c.moveTo(e.l + (e.r - e.l) * 0.1, e.y); c.quadraticCurveTo(W / 2, e.y + 3 * persp(g, z), e.r - (e.r - e.l) * 0.1, e.y); c.stroke();
  }
  // Lane marks: footprints of those who went ahead
  // The walls of water
  waterWall(g, c, -1, eF, eN);
  waterWall(g, c, 1, eF, eN);

  // Objects far → near, with the runner in between
  const list = g.objs.slice().sort((a, b) => b.z - a.z);
  let drewMe = false;
  for (const o of list) {
    if (!drewMe && o.z < PZ) { runner(g, c); drewMe = true; }
    drawObj(g, c, o);
  }
  if (!drewMe) runner(g, c);

  // Mist at the horizon
  const mist = c.createLinearGradient(0, g.hy - 10, 0, g.hy + 60);
  mist.addColorStop(0, 'rgba(240,220,200,0.5)'); mist.addColorStop(1, 'rgba(240,220,200,0)');
  c.fillStyle = mist; c.fillRect(eF.l - 30, g.hy - 10, eF.r - eF.l + 60, 50);
  verseLine(g, c);
  vignette(c, W, H, 0.45);
}

function waterWall(g, c, side, eF, eN) {
  const { W, H } = g;
  const topFar = g.hy - 30, topNear = -40;
  const xF = side < 0 ? eF.l : eF.r, xN = side < 0 ? eN.l - 200 : eN.r + 200;
  const outer = side < 0 ? 0 : W;
  // Body of water
  const wg = c.createLinearGradient(xF, 0, side < 0 ? 0 : W, 0);
  wg.addColorStop(0, '#3fb2c4'); wg.addColorStop(0.35, '#1d6f93'); wg.addColorStop(1, '#0b2c4d');
  c.fillStyle = wg;
  c.beginPath(); c.moveTo(xF, eF.y); c.lineTo(xF, topFar); c.lineTo(outer, topNear); c.lineTo(outer, H); c.lineTo(xN, H); c.closePath(); c.fill();
  // Light through the water and moving bands
  c.save(); c.clip();
  c.globalAlpha = 0.18;
  c.strokeStyle = '#d8fbff'; c.lineWidth = 2;
  for (let i = 0; i < 12; i++) {
    const k = i / 12;
    c.beginPath();
    for (let s = 0; s <= 1.001; s += 0.05) {
      const x = xF + (outer - xF) * s;
      const y = topFar + (topNear - topFar) * s + (H - topNear) * k + Math.sin(s * 9 + g.scroll * 0.25 + i) * 8;
      s ? c.lineTo(x, y) : c.moveTo(x, y);
    }
    c.stroke();
  }
  c.globalAlpha = 0.35;
  for (const f of g.fish) if (f.side === side) {
    const x = xF + (outer - xF) * f.x, y = topFar + (H - topFar) * (0.25 + f.y * 0.6);
    const s = 10 * f.s * (0.4 + Math.abs(f.x));
    c.fillStyle = '#0a2236';
    c.beginPath(); c.ellipse(x, y, s, s * 0.4, 0, 0, 7); c.fill();
    c.beginPath(); c.moveTo(x - s * side * -1, y); c.lineTo(x - s * 1.6 * side * -1, y - s * 0.5); c.lineTo(x - s * 1.6 * side * -1, y + s * 0.5); c.fill();
  }
  c.restore();
  c.globalAlpha = 1;
  // The glassy inner face catching the light
  const face = c.createLinearGradient(xF, 0, xF + (side < 0 ? -60 : 60), 0);
  face.addColorStop(0, 'rgba(210,250,255,0.55)'); face.addColorStop(1, 'rgba(210,250,255,0)');
  c.fillStyle = face;
  c.beginPath(); c.moveTo(xF, eF.y); c.lineTo(xF, topFar); c.lineTo(xF + (side < 0 ? -50 : 50), topFar); c.lineTo(xN + (side < 0 ? -60 : 60), H); c.lineTo(xN, H); c.closePath(); c.fill();
  // Foam where water meets the sand
  c.strokeStyle = 'rgba(255,255,255,0.8)'; c.lineWidth = 3;
  c.beginPath(); c.moveTo(xF, eF.y);
  for (let s = 0; s <= 1.001; s += 0.04) c.lineTo(xF + (xN - xF) * s + Math.sin(s * 30 + g.scroll) * 2 * s, eF.y + (H - eF.y) * s);
  c.stroke();
}

function drawObj(g, c, o) {
  if (o.z > FAR || o.z < -2.5) return;
  const P = project(g, o.z, o.lane);
  const s = P.p * g.rw / 3;
  c.save();
  c.globalAlpha = Math.min(1, (FAR - o.z) / 8);
  if (o.type === 'rock') {
    c.fillStyle = 'rgba(0,0,0,0.25)'; c.beginPath(); c.ellipse(P.x, P.y, s * 0.42, s * 0.1, 0, 0, 7); c.fill();
    const rg = c.createLinearGradient(P.x - s * 0.4, P.y - s * 0.4, P.x + s * 0.4, P.y);
    rg.addColorStop(0, '#b9a582'); rg.addColorStop(1, '#5c4c37');
    c.fillStyle = rg;
    c.beginPath(); c.moveTo(P.x - s * 0.42, P.y); c.lineTo(P.x - s * 0.3, P.y - s * 0.28); c.lineTo(P.x - s * 0.05, P.y - s * 0.36); c.lineTo(P.x + s * 0.28, P.y - s * 0.26); c.lineTo(P.x + s * 0.42, P.y); c.closePath(); c.fill();
    c.fillStyle = 'rgba(80,140,90,0.6)'; c.fillRect(P.x - s * 0.2, P.y - s * 0.33, s * 0.25, s * 0.05);
  } else if (o.type === 'chariot') {
    c.fillStyle = 'rgba(0,0,0,0.25)'; c.beginPath(); c.ellipse(P.x, P.y, s * 0.45, s * 0.12, 0, 0, 7); c.fill();
    // A broken chariot: the car, a big spoked wheel and a pole
    c.fillStyle = '#7b4a1f'; c.fillRect(P.x - s * 0.36, P.y - s * 0.55, s * 0.6, s * 0.4);
    c.fillStyle = gold2(c, P.x - s * 0.36, P.y - s * 0.55, s); c.fillRect(P.x - s * 0.36, P.y - s * 0.58, s * 0.6, s * 0.07);
    c.strokeStyle = '#3a2110'; c.lineWidth = Math.max(1, s * 0.05);
    c.beginPath(); c.arc(P.x + s * 0.12, P.y - s * 0.28, s * 0.28, 0, 7); c.stroke();
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + 0.3; c.beginPath(); c.moveTo(P.x + s * 0.12, P.y - s * 0.28); c.lineTo(P.x + s * 0.12 + Math.cos(a) * s * 0.28, P.y - s * 0.28 + Math.sin(a) * s * 0.28); c.stroke(); }
    c.beginPath(); c.moveTo(P.x - s * 0.36, P.y - s * 0.2); c.lineTo(P.x - s * 0.5, P.y - s * 0.02); c.stroke();
  } else if (o.type === 'manna') {
    const y = P.y - s * 0.35 + Math.sin(g.t * 5 + o.z) * s * 0.04;
    c.fillStyle = '#fff6dc'; c.beginPath(); c.ellipse(P.x, y, s * 0.12, s * 0.08, 0, 0, 7); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.9)'; c.beginPath(); c.arc(P.x - s * 0.03, y - s * 0.02, s * 0.03, 0, 7); c.fill();
  } else if (o.type === 'letter') {
    const y = P.y - s * 0.55 + Math.sin(g.t * 4 + o.z) * s * 0.05;
    const { letter } = need(g);
    const good = o.ch === letter;
    if (good && g.q.glow) { c.shadowColor = 'rgba(255,220,120,0.9)'; c.shadowBlur = s * 0.4; }
    const tw = s * 0.42;
    c.fillStyle = pattern(c, 'marble'); c.fillRect(P.x - tw / 2, y - tw / 2, tw, tw);
    c.shadowBlur = 0;
    c.strokeStyle = good ? '#e6c068' : 'rgba(120,110,100,0.8)'; c.lineWidth = Math.max(1, s * 0.03); c.strokeRect(P.x - tw / 2, y - tw / 2, tw, tw);
    c.font = `900 ${tw * 0.7}px "Cinzel", serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = '#2b2118'; c.fillText(o.ch, P.x, y + tw * 0.04);
  }
  c.restore();
}
function gold2(c, x, y, s) { const g = c.createLinearGradient(x, y, x + s * 0.6, y); g.addColorStop(0, '#a9782a'); g.addColorStop(0.5, '#ffe9a8'); g.addColorStop(1, '#8a5d1c'); return g; }

function runner(g, c) {
  const P = project(g, PZ, g.px);
  const s = P.p * g.rw / 3;
  const lift = g.jump * s * 0.28;
  const blink = g.inv > 0 && Math.floor(g.t * 12) % 2;
  c.save();
  c.fillStyle = 'rgba(0,0,0,0.28)'; c.beginPath(); c.ellipse(P.x, P.y, s * 0.26 / (1 + g.jump * 0.2), s * 0.07, 0, 0, 7); c.fill();
  if (blink) c.globalAlpha = 0.4;
  const y = P.y - lift;
  const run = Math.sin(g.t * 16) * (g.jump ? 0 : 1);
  // Legs
  c.strokeStyle = '#8a5a34'; c.lineWidth = s * 0.07; c.lineCap = 'round';
  c.beginPath(); c.moveTo(P.x - s * 0.05, y - s * 0.3); c.lineTo(P.x - s * 0.07 + run * s * 0.06, y - s * 0.02); c.moveTo(P.x + s * 0.05, y - s * 0.3); c.lineTo(P.x + s * 0.07 - run * s * 0.06, y - s * 0.02); c.stroke();
  // Robe (from behind)
  const rg = c.createLinearGradient(P.x - s * 0.2, 0, P.x + s * 0.2, 0);
  rg.addColorStop(0, '#7a1e1e'); rg.addColorStop(0.5, '#c0392b'); rg.addColorStop(1, '#6b1717');
  c.fillStyle = rg;
  c.beginPath(); c.moveTo(P.x - s * 0.19, y - s * 0.26); c.lineTo(P.x - s * 0.13, y - s * 0.72); c.lineTo(P.x + s * 0.13, y - s * 0.72); c.lineTo(P.x + s * 0.19, y - s * 0.26); c.closePath(); c.fill();
  c.fillStyle = '#e9d8a6'; c.fillRect(P.x - s * 0.15, y - s * 0.5, s * 0.3, s * 0.05);
  // Head and headcloth
  c.fillStyle = '#efe4c8'; c.beginPath(); c.arc(P.x, y - s * 0.82, s * 0.12, 0, 7); c.fill();
  c.fillStyle = '#2f5d8a'; c.fillRect(P.x - s * 0.12, y - s * 0.86, s * 0.24, s * 0.04);
  // Staff
  c.strokeStyle = '#5b3716'; c.lineWidth = s * 0.035;
  c.beginPath(); c.moveTo(P.x + s * 0.2, y - s * 0.95); c.lineTo(P.x + s * 0.24 + run * s * 0.03, y - s * 0.1); c.stroke();
  c.restore();
}

function verseLine(g, c) {
  const w = Math.min(g.W - 40, 520), x = (g.W - w) / 2, y = 112;
  scroll(c, x, y, w, 38);
  c.font = `italic 15px "IM Fell English", serif`; c.fillStyle = '#3b2410'; c.textAlign = 'center'; c.textBaseline = 'middle';
  const words = g.verse[1];
  c.fillText(words.length > 64 ? words.slice(0, 62) + '…' : words, g.W / 2, y + 19, w - 50);
}

def.thumb = g => { g.objs.push({ z: 9, lane: -1, type: 'letter', ch: need(g).letter }, { z: 16, lane: 1, type: 'chariot' }, { z: 24, lane: 0, type: 'rock' }); for (let i = 0; i < 4; i++) g.objs.push({ z: 5 + i * 1.6, lane: 1, type: 'manna' }); };
export function start(ctx) { return runGame(def, ctx); }
export { def };
export const BOT = { typical: 1500, spread: 900 };
