// Jericho Trumpets — seven laps around the city. Ram's horns slide down three lanes; tap each lane
// as its horn reaches the golden line, in time with the drum. Every good blast cracks the walls,
// and if you keep the rhythm through all seven laps, the walls come tumbling down.
import { runGame } from './shell.js';
import { pattern, vignette, gold, rr } from '../engine/art.js';
import { audio, audioNow, sfx } from '../engine/sound.js';

const LAPS = 7, BEATS = 16, LEAD = 2.2;
const WIN = { perfect: 0.075, good: 0.15, miss: 0.19 };
const LANE_NOTE = [196, 233, 294];
const VERSES = [
  ['Joshua 6:20', 'When the people heard the sound of the trumpet, and the people shouted with a great shout, the wall fell down flat.'],
  ['Hebrews 11:30', 'By faith the walls of Jericho fell down, after they were compassed about seven days.'],
  ['Psalm 150:3', 'Praise him with the sound of the trumpet: praise him with the psaltery and harp.'],
  ['Joshua 6:16', 'Shout; for the LORD hath given you the city.'],
];

function chart(rnd) {
  const notes = [], beats = [];
  let t = LEAD, prev = 1;
  for (let lap = 0; lap < LAPS; lap++) {
    const beat = 60 / (96 + lap * 7);
    for (let b = 0; b < BEATS; b++) {
      const time = t + b * beat;
      beats.push({ time, lap, strong: b % 4 === 0 });
      const on = lap === 0 ? b % 2 === 0 : true;
      if (on && !(b === BEATS - 1)) {
        let lane = Math.floor(rnd() * 3); if (lane === prev && rnd() < 0.5) lane = (lane + 1 + Math.floor(rnd() * 2)) % 3;
        prev = lane;
        notes.push({ time, lane });
        if (lap >= 3 && rnd() < (lap - 2) * 0.07) notes.push({ time, lane: (lane + 1 + Math.floor(rnd() * 2)) % 3 });
      }
      if (lap >= 2 && b < BEATS - 2 && rnd() < (lap - 1) * 0.1) notes.push({ time: time + beat / 2, lane: Math.floor(rnd() * 3) });
    }
    t += BEATS * beat;
  }
  // The great shout: all three lanes at once
  const end = t + 0.5;
  for (let l = 0; l < 3; l++) notes.push({ time: end, lane: l, shout: true });
  notes.sort((a, b) => a.time - b.time);
  return { notes, beats, end };
}

const def = {
  id: 'jericho', title: 'Jericho Trumpets', duration: 0, endDelay: 2600,
  howTo: ['Tap a lane as its horn reaches the golden line (or press A S D).', 'Keep in time with the drum: perfect blasts score most and build a combo.', 'Seven laps around Jericho, then the great shout!'],
  init(g) {
    g.verse = VERSES[Math.floor(g.rnd() * VERSES.length)];
    const ch = chart(g.rnd);
    g.notes = ch.notes; g.beats = ch.beats; g.songEnd = ch.end;
    g.combo = 0; g.best = 0; g.hits = 0; g.perfects = 0; g.misses = 0;
    g.power = 0; g.lap = 0; g.flash = [0, 0, 0]; g.judge = null;
    g.fall = 0; g.rubble = [];
    g.nextBeat = 0;
    layout(g);
    hud(g);
  },
  resize: layout,
  start(g) {
    audio();
    g.t0 = audioNow();
  },
  update(g, dt) {
    const now = songTime(g);
    // Drums, scheduled a little ahead on the audio clock so they never drift
    while (g.nextBeat < g.beats.length && g.beats[g.nextBeat].time < now + 0.15) {
      const b = g.beats[g.nextBeat++];
      sfx.drum(g.t0 + b.time, b.strong);
      if (b.lap !== g.lap) { g.lap = b.lap; hud(g); g.fx.text(`Lap ${g.lap + 1}`, g.W / 2, g.H * 0.42, { size: 30 }); }
    }
    // Horns that slipped past
    for (const n of g.notes) if (!n.done && now - n.time > WIN.miss) { n.done = true; n.missed = true; miss(g, n); }
    for (let i = 0; i < 3; i++) g.flash[i] = Math.max(0, g.flash[i] - dt * 4);
    if (g.judge) g.judge.life -= dt;
    if (now > g.songEnd + 0.6 && !g.finale) finale(g);
    if (g.finale) {
      g.fall += dt;
      for (const r of g.rubble) { r.vy += 900 * dt; r.y += r.vy * dt; r.x += r.vx * dt; r.rot += r.vr * dt; }
    }
  },
  draw,
  down(g, p) { const lane = Math.max(0, Math.min(2, Math.floor((p.x - g.trackX) / (g.trackW / 3)))); tap(g, lane); },
  key(g, k) {
    const map = { a: 0, s: 1, d: 2, j: 0, k: 1, l: 2, ArrowLeft: 0, ArrowDown: 1, ArrowRight: 2 };
    if (k.toLowerCase && map[k.length === 1 ? k.toLowerCase() : k] != null) tap(g, map[k.length === 1 ? k.toLowerCase() : k]);
    else return false;
  },
};

const songTime = g => (g.t0 != null ? audioNow() - g.t0 : -9);

function layout(g) {
  g.trackW = Math.min(g.W * 0.9, 420);
  g.trackX = (g.W - g.trackW) / 2;
  g.hitY = g.H * 0.82;
  g.wallY = g.H * 0.3;
  g.pps = g.H * 0.5; // pixels per second of fall
}

function tap(g, lane) {
  if (g.finale) return;
  const now = songTime(g);
  g.flash[lane] = 1;
  let best = null;
  for (const n of g.notes) {
    if (n.done || n.lane !== lane) continue;
    const d = Math.abs(n.time - now);
    if (d <= WIN.good && (!best || d < Math.abs(best.time - now))) best = n;
    if (n.time - now > WIN.good) break;
  }
  if (!best) { sfx.horn(LANE_NOTE[lane] * 0.5, 0, 0.12); return; }
  best.done = true;
  const d = Math.abs(best.time - now);
  const perfect = d <= WIN.perfect;
  g.combo++; g.best = Math.max(g.best, g.combo); g.hits++;
  if (perfect) g.perfects++;
  const mult = Math.min(3, 1 + Math.floor(g.combo / 10) * 0.5);
  const pts = Math.round((perfect ? 100 : 50) * mult * (best.shout ? 3 : 1));
  g.power += perfect ? 1 : 0.6;
  sfx.horn(LANE_NOTE[lane] * (best.shout ? 1.5 : 1), 0, best.shout ? 1.2 : 0.32);
  g.judge = { text: best.shout ? 'SHOUT!' : perfect ? 'Perfect' : 'Good', color: perfect ? '#ffe39a' : '#cfe9ff', life: 0.5 };
  const x = laneX(g, lane);
  g.fx.burst(x, g.hitY, { n: perfect ? 16 : 8, colors: ['#fff3c4', '#e6c068', '#ffffff'], speed: 220, spread: Math.PI, angle: -Math.PI / 2, grav: 300, shape: 'spark' });
  if (best.shout) g.fx.shake(10, 0.4);
  g.add(pts);
}
function miss(g, n) {
  g.combo = 0; g.misses++;
  g.judge = { text: 'Miss', color: '#ff9a8a', life: 0.5 };
}
function hud(g) { g.info(`<span class="chip">Lap ${Math.min(LAPS, g.lap + 1)}/${LAPS}</span>`); }

function finale(g) {
  g.finale = true;
  const total = g.notes.length;
  const acc = (g.perfects + (g.hits - g.perfects) * 0.6) / total;
  g.accuracy = acc;
  if (acc >= 0.55) {
    g.wallsFell = true;
    g.add(Math.round(acc * 2000), g.W / 2, g.H * 0.5, '#bff3c0');
    sfx.crumble(); setTimeout(() => sfx.crumble(), 300); setTimeout(() => sfx.win(), 700);
    g.fx.shake(18, 1.2);
    // The wall breaks into stones
    for (let i = 0; i < 40; i++) g.rubble.push({ x: g.W * Math.random(), y: g.wallY - Math.random() * g.H * 0.12, vx: (Math.random() - 0.5) * 80, vy: -Math.random() * 200, rot: 0, vr: (Math.random() - 0.5) * 6, s: 10 + Math.random() * 20 });
  } else sfx.bad();
  g.over('song');
}
def.endText = g => (g.wallsFell ? 'The walls fell down flat!' : 'The walls still stand… try again');

const laneX = (g, l) => g.trackX + g.trackW / 6 + l * g.trackW / 3;

// ---------- drawing ----------
function draw(g, c) {
  const { W, H } = g;
  const sky = c.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#e7b97c'); sky.addColorStop(0.45, '#f6dcae'); sky.addColorStop(1, '#a1835a');
  c.fillStyle = sky; c.fillRect(0, 0, W, H);
  walls(g, c);
  // Desert floor
  c.fillStyle = pattern(c, 'sand'); c.fillRect(0, g.wallY + 4, W, H - g.wallY);
  c.fillStyle = 'rgba(80,50,20,0.25)'; c.fillRect(0, g.wallY + 4, W, H - g.wallY);
  // The marching circle (progress around the city)
  const now = songTime(g);
  const prog = Math.max(0, Math.min(1, (now - LEAD) / (g.songEnd - LEAD)));
  priests(g, c, prog);

  // Track: dark marble with gold rails
  const tx = g.trackX, tw = g.trackW, top = g.wallY + 30;
  c.save();
  c.fillStyle = 'rgba(0,0,0,0.3)'; rr(c, tx + 4, top + 6, tw, H - top, 18); c.fill();
  c.fillStyle = pattern(c, 'nero'); rr(c, tx, top, tw, H - top, 18); c.fill();
  c.fillStyle = 'rgba(8,6,4,0.6)'; rr(c, tx, top, tw, H - top, 18); c.fill(); // calm the veins so the horns stand out
  const fade = c.createLinearGradient(0, top, 0, top + 120);
  fade.addColorStop(0, 'rgba(246,220,174,0.85)'); fade.addColorStop(1, 'rgba(246,220,174,0)');
  c.fillStyle = fade; c.fillRect(tx, top, tw, 120);
  c.fillStyle = gold(c, 0, top, 0, H);
  for (let i = 0; i <= 3; i++) c.fillRect(tx + i * tw / 3 - 1.5, top + 40, 3, H - top - 40);
  // Lane flashes
  for (let l = 0; l < 3; l++) if (g.flash[l] > 0) {
    const lg = c.createLinearGradient(0, g.hitY, 0, g.hitY - 220);
    lg.addColorStop(0, `rgba(255,226,150,${0.45 * g.flash[l]})`); lg.addColorStop(1, 'rgba(255,226,150,0)');
    c.fillStyle = lg; c.fillRect(tx + l * tw / 3, g.hitY - 220, tw / 3, 220);
  }
  // The golden line and its three receivers
  c.fillStyle = gold(c, tx, g.hitY - 4, tx + tw, g.hitY + 4); c.fillRect(tx, g.hitY - 3, tw, 6);
  for (let l = 0; l < 3; l++) medallion(c, laneX(g, l), g.hitY, tw / 8, null, 0.45 + g.flash[l] * 0.55);
  // Horns on their way
  for (const n of g.notes) {
    if (n.done && !n.missed) continue;
    const y = g.hitY - (n.time - now) * g.pps;
    if (y < top + 10 || y > H + 40) continue;
    c.globalAlpha = n.missed ? 0.3 : Math.min(1, (y - top) / 60);
    medallion(c, laneX(g, n.lane), y, tw / 8.6, n.shout ? 'shout' : 'horn', 1, g.q.glow);
    c.globalAlpha = 1;
  }
  c.restore();
  // Combo and judgement
  if (g.judge && g.judge.life > 0) {
    c.globalAlpha = Math.min(1, g.judge.life * 3);
    c.font = '900 30px "Cinzel", serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = 'rgba(30,16,4,0.7)'; c.fillText(g.judge.text, W / 2 + 2, g.hitY - 132);
    c.fillStyle = g.judge.color; c.fillText(g.judge.text, W / 2, g.hitY - 134);
    c.globalAlpha = 1;
  }
  if (g.combo >= 5) { c.font = '700 16px "Cinzel", serif'; c.textAlign = 'center'; c.fillStyle = '#fff3c4'; c.fillText(`${g.combo} combo · ×${Math.min(3, 1 + Math.floor(g.combo / 10) * 0.5)}`, W / 2, g.hitY - 104); }
  if (now < LEAD && g.running) { c.font = '900 26px "Cinzel", serif'; c.textAlign = 'center'; c.fillStyle = '#3b2410'; c.fillText('Get ready…', W / 2, g.H * 0.55); }
  vignette(c, W, H, 0.35);
}

function walls(g, c) {
  const { W } = g;
  const total = g.notes.length || 1;
  const crack = Math.min(1, g.power / (total * 0.75));
  const base = g.wallY;
  const drop = g.wallsFell ? Math.min(1, g.fall / 1.2) : 0;
  c.save();
  // Wall body
  const wh = g.H * 0.13 * (1 - drop * 0.85);
  c.fillStyle = pattern(c, 'sand');
  c.fillRect(0, base - wh, W, wh + 6);
  c.fillStyle = 'rgba(90,60,25,0.25)'; c.fillRect(0, base - wh, W, wh + 6);
  // Brick courses
  c.strokeStyle = 'rgba(80,50,20,0.35)'; c.lineWidth = 1;
  for (let y = base - wh + 10; y < base; y += 12) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
  // Towers and crenels
  if (!drop) {
    for (let x = 10; x < W; x += W / 4) {
      c.fillStyle = pattern(c, 'sand'); c.fillRect(x, base - wh - 26, 46, wh + 26);
      c.fillStyle = 'rgba(60,35,10,0.25)'; c.fillRect(x + 36, base - wh - 26, 10, wh + 26);
      for (let k = 0; k < 3; k++) { c.fillStyle = pattern(c, 'sand'); c.fillRect(x + k * 17, base - wh - 36, 11, 10); }
      c.fillStyle = '#3b2410'; c.fillRect(x + 18, base - wh - 10, 8, 12);
    }
    for (let x = 0; x < W; x += 16) { c.fillStyle = pattern(c, 'sand'); c.fillRect(x, base - wh - 9, 10, 9); }
  }
  // Cracks spreading as the trumpets sound
  if (crack > 0.05) {
    c.strokeStyle = 'rgba(40,20,5,0.75)'; c.lineWidth = 1.6;
    const n = Math.floor(crack * 14);
    for (let i = 0; i < n; i++) {
      const x = (i * 97 % W) + 12;
      c.beginPath(); c.moveTo(x, base - wh);
      let yy = base - wh, xx = x;
      for (let s = 0; s < 4; s++) { xx += ((i * 31 + s * 17) % 20) - 10; yy += wh / 4 * Math.min(1, crack * 1.5); c.lineTo(xx, yy); }
      c.stroke();
    }
  }
  c.restore();
  for (const r of g.rubble) { c.save(); c.translate(r.x, r.y); c.rotate(r.rot); c.fillStyle = pattern(c, 'sand'); c.fillRect(-r.s / 2, -r.s / 3, r.s, r.s * 0.66); c.restore(); }
  if (drop) { c.fillStyle = `rgba(230,205,160,${0.6 * (1 - Math.min(1, g.fall / 2.5))})`; c.fillRect(0, 0, W, g.H); }
}

function priests(g, c, prog) {
  // Seven laps: little priests marching along the foot of the wall
  const y = g.wallY + 18;
  const x = ((prog * LAPS) % 1) * (g.W + 80) - 40;
  for (let i = 0; i < 5; i++) {
    const px = x - i * 18;
    if (px < -20 || px > g.W + 20) continue;
    const bob = Math.sin(g.t * 10 + i) * 1.5;
    c.fillStyle = i === 2 ? '#e8d27a' : '#efe6d2';
    c.fillRect(px - 4, y - 16 + bob, 8, 14);
    c.fillStyle = '#b07d4a'; c.beginPath(); c.arc(px, y - 19 + bob, 3.5, 0, 7); c.fill();
    if (i !== 2) { c.strokeStyle = '#d9b26a'; c.lineWidth = 2; c.beginPath(); c.moveTo(px + 3, y - 18 + bob); c.quadraticCurveTo(px + 10, y - 22 + bob, px + 12, y - 28 + bob); c.stroke(); }
  }
}

function medallion(c, x, y, r, kind, alpha = 1, glow) {
  c.save();
  c.globalAlpha *= alpha;
  if (glow && kind) { c.shadowColor = 'rgba(255,214,120,0.9)'; c.shadowBlur = r * 0.8; }
  c.fillStyle = gold(c, x - r, y - r, x + r, y + r); c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
  c.shadowBlur = 0;
  if (kind) {
    c.fillStyle = pattern(c, kind === 'shout' ? 'rosso' : 'marble'); c.beginPath(); c.arc(x, y, r * 0.8, 0, 7); c.fill();
    // A ram's horn engraved in the stone
    c.strokeStyle = kind === 'shout' ? '#fff3c4' : '#5a4430'; c.lineWidth = r * 0.16; c.lineCap = 'round';
    c.beginPath(); c.moveTo(x - r * 0.45, y + r * 0.3); c.quadraticCurveTo(x - r * 0.1, y - r * 0.05, x + r * 0.35, y - r * 0.15); c.quadraticCurveTo(x + r * 0.55, y - r * 0.4, x + r * 0.4, y - r * 0.5); c.stroke();
  } else { c.strokeStyle = 'rgba(255,243,196,0.9)'; c.lineWidth = 2; c.beginPath(); c.arc(x, y, r * 0.78, 0, 7); c.stroke(); }
  c.restore();
}

export function start(ctx) { return runGame(def, ctx); }
export { def };
export const BOT = { typical: 14000, spread: 7000 };
