// Word Tray: seven ivory tiles on a wooden rack. Spell as many Bible words as you can before the
// timer runs out; longer words score more, and using all seven letters earns the Full Tray bonus.
import * as THREE from 'three';
import { makeTile, makeRack, glow } from '../engine/pieces.js';
import { sfx, buzz } from '../engine/sound.js';
import { WORDS, TRAY_WORDS } from '../data/words.js';
import { h, esc, sheet, floatScore, fmtTime, seeded, shuffleWith, todayKey } from '../ui.js';

export const TRAY_SECONDS = 90;
const POINTS = { 3: 100, 4: 200, 5: 400, 6: 700, 7: 1200 };
export const FULL_TRAY_BONUS = 500;

function canMake(word, letters) {
  const pool = {};
  for (const c of letters) pool[c] = (pool[c] || 0) + 1;
  for (const c of word) { if (!pool[c]) return false; pool[c]--; }
  return true;
}

/** The round for a seed: the tray word, its shuffled letters and every Bible word hidden in it. */
export function trayFor(seed) {
  const rnd = seeded('tray:' + seed);
  const [word] = TRAY_WORDS[Math.floor(rnd() * TRAY_WORDS.length)];
  const letters = shuffleWith(word.split(''), rnd);
  const answers = [...WORDS].filter(w => w.length >= 3 && w.length <= 7 && canMake(w, word)).sort((a, b) => b.length - a.length || a.localeCompare(b));
  return { word, letters, answers };
}

export function scoreWord(w, trayWord) {
  return (POINTS[w.length] || 0) + (w.length === 7 && w === trayWord ? FULL_TRAY_BONUS : 0);
}

/**
 * Starts a round on the table. ctx: { table, ui, mode, seed, match?, onExit }.
 * `match` (ranked/casual online) gives: startAt, endAt, report(score, words), and fills the versus bar.
 */
export function start(ctx) {
  const { table, ui } = ctx;
  const physical = table.q.physical;
  const seed = ctx.seed || (ctx.mode === 'daily' ? todayKey() : String(Math.random()).slice(2));
  const round = trayFor(seed);
  const answerSet = new Set(round.answers);
  const found = [];
  let score = 0, over = false;
  const duration = TRAY_SECONDS * 1000;
  const startAt = ctx.match ? ctx.match.startAt : performance.now();
  const now = () => (ctx.match ? ctx.match.now() : performance.now());

  table.clear();
  table.frame([0, 10, 4.2], [0, 0, 1.1], 900, 8.0);

  // ---- 3D: rack + tiles ----
  const rack = makeRack(7.8, { physical, quality: table.q.texture });
  rack.position.set(0, 0, 2.1);
  table.add(rack);
  const slotX = i => (i - 3) * 1.02;
  const rackPos = i => [slotX(i), 0.45, 2.05];
  const tiles = round.letters.map((L, i) => {
    const t = makeTile(L, { physical });
    t.position.set(slotX(i), 3 + i * 0.4, 2.05);
    t.userData.slot = i;
    t.userData.inLine = false;
    table.add(t);
    table.moveTo(t, rackPos(i), 500 + i * 70).then(() => i === 0 && sfx.place());
    return t;
  });
  table.pickables = tiles;
  let line = []; // tiles in the word being built, in order

  const lineX = (i, n) => (i - (n - 1) / 2) * 1.02;
  function layoutLine() {
    line.forEach((t, i) => table.moveTo(t, [lineX(i, line.length), 0.15, 0.1], 180, { arc: 0.4 }));
    wordEl.textContent = line.map(t => t.userData.letter).join('');
    wordEl.className = 'word-line';
  }
  function toLine(t) {
    if (over || t.userData.inLine) return;
    t.userData.inLine = true;
    line.push(t);
    glow(t, '#c8902f');
    sfx.click(); buzz(8);
    layoutLine();
  }
  function toRack(t) {
    t.userData.inLine = false;
    line = line.filter(x => x !== t);
    glow(t, null);
    table.moveTo(t, rackPos(t.userData.slot), 200, { arc: 0.3 });
    layoutLine();
  }
  function clearLine() { [...line].forEach(toRack); }
  table.onPick = t => { if (t.userData.inLine) toRack(t); else toLine(t); };

  function shuffle() {
    if (over) return;
    clearLine();
    const order = shuffleWith(tiles.map((_, i) => i), Math.random);
    tiles.forEach((t, i) => { t.userData.slot = order[i]; table.moveTo(t, rackPos(order[i]), 320, { arc: 0.8 }); });
    sfx.dice();
  }

  async function submit() {
    if (over || !line.length) return;
    const w = line.map(t => t.userData.letter).join('');
    if (w.length < 3) return bad('3 letters or more');
    if (found.includes(w)) return bad('Already found');
    if (!answerSet.has(w)) return bad('Not in our Bible word list');
    const pts = scoreWord(w, round.word);
    found.push(w);
    score += pts;
    const done = [...line];
    done.forEach(t => glow(t, '#2e7d4f'));
    wordEl.className = 'word-line good';
    const r = wordEl.getBoundingClientRect();
    floatScore('+' + pts, r.left + r.width / 2 - 30, r.top);
    if (w.length === 7) { sfx.great(); buzz(40); ui.toast('Full Tray! +' + FULL_TRAY_BONUS); } else sfx.good();
    await Promise.all(done.map((t, i) => table.tween(260, k => { t.position.y = 0.15 + Math.sin(k * Math.PI) * 0.9; t.rotation.z = k * Math.PI * 2 * (i % 2 ? 1 : -1); })));
    done.forEach(t => { t.rotation.z = 0; });
    clearLine();
    render();
    if (ctx.match) ctx.match.report(score, found.length);
  }
  function bad(why) {
    sfx.bad(); buzz(30);
    wordEl.className = 'word-line bad';
    ui.toast(why);
    line.forEach(t => glow(t, '#9b1c1c'));
    setTimeout(clearLine, 380);
  }

  // ---- HUD ----
  const byLen = n => round.answers.filter(w => w.length === n).length;
  const hud = h(`<div class="screen">
    <div class="hud">
      <button class="gbtn round ivory" data-act="exit" aria-label="Leave">✕</button>
      <div class="timer"><span>1:30</span></div>
      <div class="spacer"></div>
      <div class="score"><small>SCORE</small><span data-score>0</span></div>
    </div>
    <div class="versus hidden" data-versus></div>
    <div class="progress-dots" data-progress></div>
    <div class="word-line" data-word></div>
    <div class="found" data-found></div>
    <div class="dock">
      <button class="gbtn round sapphire" data-act="shuffle" aria-label="Shuffle">⟳</button>
      <button class="gbtn ivory" data-act="clear">Clear</button>
      <button class="gbtn gold" data-act="submit" style="min-width:130px">Submit</button>
    </div>
  </div>`);
  ui.mount(hud);
  const wordEl = hud.querySelector('[data-word]');
  const timerEl = hud.querySelector('.timer');
  function render() {
    hud.querySelector('[data-score]').textContent = score;
    hud.querySelector('[data-found]').innerHTML = found.slice().reverse().map(w => `<span class="chip ${w.length >= 6 ? 'long' : ''}">${esc(w)}</span>`).join('');
    hud.querySelector('[data-progress]').innerHTML = [3, 4, 5, 6, 7].filter(byLen).map(n => `<span>${n} letters: ${found.filter(w => w.length === n).length}/${byLen(n)}</span>`).join('');
  }
  render();
  if (ctx.match) ctx.match.attachVersus(hud.querySelector('[data-versus]'));

  hud.addEventListener('click', e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'exit') return leave();
    if (act === 'shuffle') shuffle();
    if (act === 'clear') clearLine();
    if (act === 'submit') submit();
  });
  // Keyboard: type letters, Enter to submit, Backspace to take one back, Space to shuffle.
  function onKey(e) {
    if (over) return;
    if (e.key === 'Enter') return submit();
    if (e.key === 'Backspace') { const t = line[line.length - 1]; if (t) toRack(t); return; }
    if (e.key === ' ') { e.preventDefault(); return shuffle(); }
    const L = e.key.toUpperCase();
    if (/^[A-Z]$/.test(L)) { const t = tiles.find(x => !x.userData.inLine && x.userData.letter === L); if (t) toLine(t); }
  }
  window.addEventListener('keydown', onKey);

  // Timer.
  let lastSec = null;
  const tick = () => {
    const left = duration - (now() - startAt);
    timerEl.style.setProperty('--p', Math.max(0, left / duration));
    timerEl.querySelector('span').textContent = fmtTime(left);
    timerEl.classList.toggle('low', left < 10000);
    const sec = Math.ceil(left / 1000);
    if (left < 10000 && sec !== lastSec) { sfx.tick(); lastSec = sec; }
    if (left <= 0) finish();
  };
  table.updaters.add(tick);

  // A gentle idle sway on the rack tiles, so the table feels alive.
  table.updaters.add((dt, t) => tiles.forEach((tile, i) => { if (!tile.userData.inLine) tile.rotation.y = Math.sin(t / 900 + i) * 0.03; }));

  function finish() {
    if (over) return;
    over = true;
    table.updaters.delete(tick);
    clearLine();
    sfx.win();
    const result = { game: 'tray', score, words: found.slice(), total: round.answers.length, trayWord: round.word, seed };
    if (ctx.match) { ctx.match.finish(result); return; }
    saveBest(result);
    const missed = round.answers.filter(w => !found.includes(w));
    const best = found.slice().sort((a, b) => b.length - a.length)[0];
    const s = sheet(`<div class="center">
      <div class="result-medal">📜</div>
      <h2 class="gold-text">Time!</h2>
      <div class="stat-row"><div><b>${score}</b><span>SCORE</span></div><div><b>${found.length}/${round.answers.length}</b><span>WORDS</span></div><div><b>${esc(best || '—')}</b><span>BEST</span></div></div>
      <p class="muted">The full tray was <b>${esc(round.word)}</b>.</p>
      <div class="found" style="max-height:140px;justify-content:center;margin-bottom:14px">${missed.slice(0, 40).map(w => `<span class="chip missed">${esc(w)}</span>`).join('')}</div>
      <div class="row"><button class="gbtn ivory grow" data-a="lobby">Lobby</button><button class="gbtn gold grow" data-a="again">Play again</button></div>
    </div>`, { center: true });
    s.el.addEventListener('click', e => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === 'again') { s.close(); ctx.restart(); }
      if (a === 'lobby') { s.close(); leave(); }
    });
  }

  function leave() { cleanup(); ctx.onExit(); }
  function cleanup() {
    over = true;
    window.removeEventListener('keydown', onKey);
    table.clear();
  }
  return { cleanup, state: () => ({ score, found: found.slice() }) };
}

function saveBest(r) {
  const key = 'ggplay_best_tray';
  const best = Number(localStorage.getItem(key) || 0);
  if (r.score > best) localStorage.setItem(key, String(r.score));
}
