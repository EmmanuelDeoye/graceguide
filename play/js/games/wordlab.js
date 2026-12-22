// Word Lab: three glass flasks on a lab bench. Each holds a scrambled word from a verse: tap the floating
// letters in order to unscramble it and the flask fills with light. Then rebuild the whole verse from
// wooden word blocks, in order. Fewer hints and mistakes, and a quicker finish, mean a higher score.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { makeTile, glow } from '../engine/pieces.js';
import { wood, label } from '../engine/textures.js';
import { sfx, buzz } from '../engine/sound.js';
import { VERSES } from '../data/verses.js';
import { h, esc, sheet, floatScore, fmtTime, seeded, shuffleWith, todayKey } from '../ui.js';

export const LAB_LIMIT_MS = 4 * 60 * 1000; // a round ends after 4 minutes, done or not

/** The round for a seed: a verse, its words, and the three words to unscramble. */
export function labFor(seed) {
  const rnd = seeded('lab:' + seed);
  const [ref, text] = VERSES[Math.floor(rnd() * VERSES.length)];
  const words = text.split(/\s+/);
  const clean = w => w.replace(/[^A-Za-z]/g, '').toUpperCase();
  const candidates = [...new Set(words.map(clean).filter(w => w.length >= 4))];
  const picks = shuffleWith(candidates, rnd).sort((a, b) => b.length - a.length).slice(0, 3);
  const scrambles = picks.map(w => {
    let s = shuffleWith(w.split(''), rnd);
    for (let i = 0; i < 5 && s.join('') === w; i++) s = shuffleWith(w.split(''), rnd);
    return { word: w, letters: s };
  });
  return { ref, text, words, scrambles };
}

function flask(color, physical, quality) {
  const g = new THREE.Group();
  const pts = [[0, 0], [0.75, 0.02], [0.82, 0.12], [0.82, 0.9], [0.62, 1.3], [0.26, 1.55], [0.24, 2.2], [0.3, 2.28]].map(([x, y]) => new THREE.Vector2(x, y));
  const glassMat = physical && quality === 'high'
    ? new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.04, transmission: 1, thickness: 0.25, ior: 1.45, clearcoat: 1, side: THREE.DoubleSide, transparent: true })
    : new THREE.MeshPhysicalMaterial({ color: '#dff3ff', roughness: 0.05, metalness: 0, transparent: true, opacity: 0.28, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false });
  const glass = new THREE.Mesh(new THREE.LatheGeometry(pts, 48), glassMat);
  glass.renderOrder = 2;
  const liquidPts = [[0, 0.04], [0.72, 0.06], [0.77, 0.14], [0.77, 0.85], [0, 0.85]].map(([x, y]) => new THREE.Vector2(x, y));
  const liquidMat = new THREE.MeshPhysicalMaterial({ color, emissive: color, emissiveIntensity: 0.25, roughness: 0.15, transparent: true, opacity: 0.85, clearcoat: 1 });
  const liquid = new THREE.Mesh(new THREE.LatheGeometry(liquidPts, 48), liquidMat);
  liquid.scale.y = 0.15;
  const cork = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.22, 0.3, 24), new THREE.MeshStandardMaterial({ color: '#b98a55', roughness: 0.9 }));
  cork.position.y = 2.32;
  g.add(liquid, glass, cork);
  g.userData = { liquid, liquidMat, glassMat };
  return g;
}

function wordBlock(text, physical, woodTex) {
  const w = Math.max(1.1, 0.34 * text.length + 0.5);
  const g = new THREE.Group();
  const mat = physical
    ? new THREE.MeshPhysicalMaterial({ map: woodTex.map, roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.12 })
    : new THREE.MeshStandardMaterial({ map: woodTex.map, roughness: 0.5 });
  const body = new THREE.Mesh(new RoundedBoxGeometry(w, 0.3, 0.72, 3, 0.08), mat);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.94, 0.62), new THREE.MeshStandardMaterial({ map: label(text, { w: Math.round(w * 210), h: 160, color: '#fdf3dc', font: '800 96px "Playfair Display", Georgia, serif' }), transparent: true, roughness: 0.5 }));
  face.rotation.x = -Math.PI / 2; face.position.y = 0.152;
  g.add(body, face);
  g.userData = { pick: true, kind: 'block', text, width: w };
  return g;
}

export function start(ctx) {
  const { table, ui } = ctx;
  const physical = table.q.physical;
  const seed = ctx.seed || (ctx.mode === 'daily' ? todayKey() : String(Math.random()).slice(2));
  const round = labFor(seed);
  let score = 0, hints = 0, mistakes = 0, over = false, stage = 'scramble', current = 0;
  const startAt = ctx.match ? ctx.match.startAt : performance.now();
  const now = () => (ctx.match ? ctx.match.now() : performance.now());

  table.clear();
  table.frame([0, 9.5, 6.5], [0, 0.6, 0.4], 900, 8.6);

  // Bench and flasks.
  const benchWood = wood(Math.min(512, table.q.texture), { light: '#9a6a3c', dark: '#4a2c15', seed: 31, stretch: 5 });
  const bench = new THREE.Mesh(new RoundedBoxGeometry(9, 0.25, 2.2, 3, 0.08), physical ? new THREE.MeshPhysicalMaterial({ map: benchWood.map, roughness: 0.45, clearcoat: 0.9 }) : new THREE.MeshStandardMaterial({ map: benchWood.map }));
  bench.position.set(0, 0.125, -1.6);
  table.add(bench);
  const colors = ['#e0b04a', '#58a6e8', '#cf5c8b'];
  const flasks = round.scrambles.map((s, i) => {
    const f = flask(colors[i], physical, table.qualityName);
    f.position.set((i - 1) * 2.8, 0.25, -1.6);
    f.scale.setScalar(0.9);
    table.add(f);
    return f;
  });

  // ---- HUD ----
  const hud = h(`<div class="screen">
    <div class="hud">
      <button class="gbtn round ivory" data-act="exit" aria-label="Leave">✕</button>
      <div class="timer"><span>0:00</span></div>
      <div class="spacer"></div>
      <div class="score"><small>SCORE</small><span data-score>0</span></div>
    </div>
    <div class="versus hidden" data-versus></div>
    <div class="progress-dots" data-stage></div>
    <div class="word-line" data-word></div>
    <div class="panel parchment hidden" data-verse style="margin:0 12px;padding:12px 14px;font-family:'Playfair Display',serif;font-size:17px;line-height:1.45;min-height:64px"></div>
    <div class="dock">
      <button class="gbtn sapphire" data-act="hint">Hint</button>
      <button class="gbtn ivory" data-act="clear">Clear</button>
    </div>
  </div>`);
  ui.mount(hud);
  if (ctx.match) ctx.match.attachVersus(hud.querySelector('[data-versus]'));
  const wordEl = hud.querySelector('[data-word]'), verseEl = hud.querySelector('[data-verse]');
  const setScore = () => { hud.querySelector('[data-score]').textContent = score; if (ctx.match) ctx.match.report(score, stage === 'rebuild' ? placed : current); };

  // ---- Stage 1: scrambles ----
  let letterTiles = [], picked = [];
  function showScramble(i) {
    const s = round.scrambles[i];
    hud.querySelector('[data-stage]').innerHTML = round.scrambles.map((x, k) => `<span>${k < i ? '✓ ' + x.word : k === i ? 'Flask ' + (k + 1) : 'Flask ' + (k + 1)}</span>`).join('') + '<span>Then: rebuild the verse</span>';
    flasks.forEach((f, k) => table.moveTo(f, [(k - 1) * 2.8, k === i ? 0.6 : 0.25, -1.6], 300));
    const n = s.letters.length, gap = Math.min(1.0, 7.6 / n);
    letterTiles = s.letters.map((L, k) => {
      const t = makeTile(L, { physical });
      const x = (k - (n - 1) / 2) * gap;
      t.position.set(flasks[i].position.x, 1.8, -1.6);
      t.scale.setScalar(Math.min(1, gap / 1.0));
      t.userData.home = [x, 0.2, 0.6];
      t.userData.idx = k;
      table.add(t);
      table.moveTo(t, t.userData.home, 420 + k * 50, { arc: 1.2 });
      return t;
    });
    table.pickables = letterTiles;
    picked = [];
    renderWord();
  }
  function renderWord() {
    const s = round.scrambles[current];
    if (!s) return;
    wordEl.className = 'word-line';
    wordEl.textContent = s.word.split('').map((_, k) => picked[k] ? picked[k].userData.letter : '_').join(' ');
  }
  function pickLetter(t) {
    if (picked.includes(t)) { // tap again: put it back
      picked = picked.filter(x => x !== t);
      glow(t, null);
      table.moveTo(t, t.userData.home, 200);
      return renderWord();
    }
    const s = round.scrambles[current];
    const n = s.word.length, k = picked.length, gap = Math.min(1.0, 7.6 / n);
    picked.push(t);
    glow(t, '#c8902f');
    sfx.click(); buzz(8);
    table.moveTo(t, [(k - (n - 1) / 2) * gap, 0.2, 2.3], 200, { arc: 0.6 });
    renderWord();
    if (picked.length === n) checkWord();
  }
  async function checkWord() {
    const s = round.scrambles[current];
    const w = picked.map(t => t.userData.letter).join('');
    if (w !== s.word) {
      mistakes++; score = Math.max(0, score - 50); setScore();
      sfx.bad(); buzz(30);
      wordEl.className = 'word-line bad';
      picked.forEach(t => glow(t, '#9b1c1c'));
      setTimeout(() => { picked.forEach(t => { glow(t, null); table.moveTo(t, t.userData.home, 220); }); picked = []; renderWord(); }, 420);
      return;
    }
    const pts = 300 + 50 * s.word.length;
    score += pts; setScore();
    sfx.great(); buzz(30);
    wordEl.className = 'word-line good';
    const r = wordEl.getBoundingClientRect();
    floatScore('+' + pts, r.left + r.width / 2 - 30, r.top);
    picked.forEach(t => glow(t, '#2e7d4f'));
    const f = flasks[current];
    table.tween(900, k => { f.userData.liquid.scale.y = 0.15 + 0.85 * k; f.userData.liquidMat.emissiveIntensity = 0.25 + k * 0.6; });
    for (let i = 0; i < 6; i++) setTimeout(sfx.bubble, i * 90);
    await Promise.all(picked.map((t, i) => table.moveTo(t, [f.position.x, 2.4, -1.6], 380 + i * 60, { arc: 1 })));
    letterTiles.forEach(t => table.stage.remove(t));
    current++;
    if (current < round.scrambles.length) showScramble(current);
    else startRebuild();
  }
  function hint() {
    if (over) return;
    if (stage === 'scramble') {
      const s = round.scrambles[current];
      const k = picked.length;
      if (k >= s.word.length) return;
      // Undo any wrong letters already placed, then place the right next one.
      const wrongFrom = picked.findIndex((t, j) => t.userData.letter !== s.word[j]);
      if (wrongFrom !== -1) { picked.slice(wrongFrom).forEach(t => { glow(t, null); table.moveTo(t, t.userData.home, 200); }); picked = picked.slice(0, wrongFrom); }
      const want = s.word[picked.length];
      const t = letterTiles.find(x => !picked.includes(x) && x.userData.letter === want);
      hints++; score = Math.max(0, score - 150); setScore();
      ui.toast('Hint: −150');
      if (t) pickLetter(t);
    } else {
      const next = blocks.find(b => b.userData.order === placed);
      if (next) { hints++; score = Math.max(0, score - 80); setScore(); glow(next, '#c8902f'); next.children[0].material.emissive = new THREE.Color('#5a3a00'); ui.toast('Hint: −80'); }
    }
  }
  function clear() {
    if (stage !== 'scramble') return;
    picked.forEach(t => { glow(t, null); table.moveTo(t, t.userData.home, 200); });
    picked = []; renderWord();
  }

  // ---- Stage 2: rebuild the verse ----
  let blocks = [], placed = 0;
  async function startRebuild() {
    stage = 'rebuild';
    wordEl.classList.add('hidden');
    verseEl.classList.remove('hidden');
    hud.querySelector('[data-stage]').innerHTML = '<span>Tap the words in order to rebuild the verse</span>';
    flasks.forEach((f, i) => table.moveTo(f, [(i - 1) * 2.8, 0.25, -1.6], 300));
    const blockWood = wood(256, { light: '#7a4a24', dark: '#3a200c', seed: 41, stretch: 3 });
    const order = round.words.map((w, i) => ({ w, i }));
    const shuffled = shuffleWith(order, Math.random);
    // Lay the blocks out in rows on the felt.
    const rows = []; let row = [], rowW = 0;
    const maxW = 8.2;
    shuffled.forEach(o => {
      const bw = Math.max(1.1, 0.34 * o.w.length + 0.5) + 0.2;
      if (rowW + bw > maxW && row.length) { rows.push(row); row = []; rowW = 0; }
      row.push({ ...o, bw }); rowW += bw;
    });
    if (row.length) rows.push(row);
    const rowGap = Math.min(0.95, 4.2 / rows.length);
    blocks = [];
    rows.forEach((r, ri) => {
      const total = r.reduce((a, b) => a + b.bw, 0);
      let x = -total / 2;
      r.forEach(o => {
        const b = wordBlock(o.w, physical, blockWood);
        b.userData.order = o.i;
        b.position.set(x + o.bw / 2, 4, ri * rowGap - 0.1);
        table.add(b);
        table.moveTo(b, [x + o.bw / 2, 0.15, ri * rowGap - 0.1], 400 + Math.random() * 400);
        blocks.push(b);
        x += o.bw;
      });
    });
    table.pickables = blocks;
    sfx.dice();
    renderVerse();
  }
  function renderVerse() {
    verseEl.innerHTML = round.words.map((w, i) => i < placed ? `<span>${esc(w)}</span>` : `<span style="opacity:0.25">${'•'.repeat(Math.min(6, w.length))}</span>`).join(' ') + `<div class="muted" style="margin-top:6px;font-family:Inter">${esc(round.ref)}</div>`;
  }
  function pickBlock(b) {
    if (b.userData.order === placed || round.words[placed] === b.userData.text) {
      // The right word (or an identical word elsewhere in the verse).
      placed++;
      score += 60; setScore();
      sfx.place(); buzz(8);
      blocks = blocks.filter(x => x !== b);
      table.pickables = blocks;
      // Swap orders if an identical word was tapped, so the remaining blocks stay correct.
      if (b.userData.order !== placed - 1) { const twin = blocks.find(x => x.userData.order === placed - 1); if (twin) twin.userData.order = b.userData.order; }
      table.moveTo(b, [b.position.x, 3, -3], 350, { arc: 1 }).then(() => table.stage.remove(b));
      renderVerse();
      if (placed === round.words.length) finish();
    } else {
      mistakes++; score = Math.max(0, score - 40); setScore();
      sfx.bad(); buzz(25);
      glow(b, '#9b1c1c');
      const x0 = b.position.x;
      table.tween(300, k => { b.position.x = x0 + Math.sin(k * Math.PI * 6) * 0.12 * (1 - k); }).then(() => glow(b, null));
    }
  }

  table.onPick = o => { if (over) return; if (o.userData.kind === 'tile') pickLetter(o); else if (o.userData.kind === 'block') pickBlock(o); };
  hud.addEventListener('click', e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'exit') return leave();
    if (act === 'hint') hint();
    if (act === 'clear') clear();
  });
  function onKey(e) {
    if (over || stage !== 'scramble') return;
    if (e.key === 'Backspace') { const t = picked[picked.length - 1]; if (t) pickLetter(t); return; }
    const L = e.key.toUpperCase();
    if (/^[A-Z]$/.test(L)) { const t = letterTiles.find(x => !picked.includes(x) && x.userData.letter === L); if (t) pickLetter(t); }
  }
  window.addEventListener('keydown', onKey);

  const timerEl = hud.querySelector('.timer');
  const tick = () => {
    const el = now() - startAt;
    timerEl.style.setProperty('--p', Math.max(0, 1 - el / LAB_LIMIT_MS));
    timerEl.querySelector('span').textContent = fmtTime(el);
    timerEl.classList.toggle('low', LAB_LIMIT_MS - el < 20000);
    if (el >= LAB_LIMIT_MS) finish();
  };
  table.updaters.add(tick);
  table.updaters.add((dt, t) => {
    letterTiles.forEach((tile, i) => { if (!picked.includes(tile)) tile.position.y = 0.2 + Math.sin(t / 380 + i) * 0.06; });
  });

  showScramble(0);

  function finish() {
    if (over) return;
    over = true;
    table.updaters.delete(tick);
    const secs = Math.round((now() - startAt) / 1000);
    const complete = placed === round.words.length;
    const timeBonus = complete ? Math.max(0, 600 - secs * 4) : 0;
    score += timeBonus;
    setScore();
    sfx.win();
    const result = { game: 'lab', score, ref: round.ref, complete, hints, mistakes, secs, seed };
    if (ctx.match) { ctx.match.finish(result); return; }
    const s = sheet(`<div class="center">
      <div class="result-medal">⚗️</div>
      <h2 class="gold-text">${complete ? 'Verse restored!' : 'Time!'}</h2>
      <div class="panel parchment" style="text-align:left;font-family:'Playfair Display',serif;font-size:17px;line-height:1.45;margin-bottom:12px">“${esc(round.text)}”<div class="muted" style="font-family:Inter;margin-top:6px">${esc(round.ref)} (KJV)</div></div>
      <div class="stat-row"><div><b>${score}</b><span>SCORE</span></div><div><b>${fmtTime(secs * 1000)}</b><span>TIME</span></div><div><b>${hints}</b><span>HINTS</span></div></div>
      ${timeBonus ? `<p class="muted">Includes a +${timeBonus} speed bonus.</p>` : ''}
      <div class="row"><button class="gbtn ivory grow" data-a="lobby">Lobby</button><button class="gbtn gold grow" data-a="again">Next verse</button></div>
    </div>`, { center: true });
    s.el.addEventListener('click', e => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === 'again') { s.close(); ctx.restart(); }
      if (a === 'lobby') { s.close(); leave(); }
    });
  }
  function leave() { cleanup(); ctx.onExit(); }
  function cleanup() { over = true; window.removeEventListener('keydown', onKey); table.clear(); }
  return { cleanup };
}
