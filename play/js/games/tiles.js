// Scripture Tiles on the table: an inlaid board, your rack below it, the opponent's moves flying in.
// Practice and Daily are against Elder Bot; online games pass moves through `ctx.match`.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { makeTile, makeRack, glow } from '../engine/pieces.js';
import { wood } from '../engine/textures.js';
import { sfx, buzz } from '../engine/sound.js';
import { TilesGame, N, CENTER, BONUS, BONUS_INFO, RACK } from './tiles-core.js';
import { h, esc, sheet, floatScore, fmtTime, todayKey } from '../ui.js';

const CELL = 1;
const half = (N - 1) / 2;
const cellPos = (r, c) => [(c - half) * CELL, 0.32, (r - half) * CELL];
const TURN_MS = 75000;

function boardTexture(size) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d'), s = size / N;
  const g = x.createLinearGradient(0, 0, size, size);
  g.addColorStop(0, '#f4e6c3'); g.addColorStop(1, '#e2cd9c');
  x.fillStyle = g; x.fillRect(0, 0, size, size);
  for (let r = 0; r < N; r++) for (let col = 0; col < N; col++) {
    const b = BONUS[r * N + col], px = col * s, py = r * s;
    if (b) {
      const info = BONUS_INFO[b];
      const gr = x.createRadialGradient(px + s * 0.4, py + s * 0.35, s * 0.05, px + s / 2, py + s / 2, s * 0.7);
      gr.addColorStop(0, '#ffffff55'); gr.addColorStop(0.25, info.color); gr.addColorStop(1, info.color);
      x.fillStyle = gr; x.fillRect(px + s * 0.06, py + s * 0.06, s * 0.88, s * 0.88);
      x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.font = `800 ${s * (b === 'crown' ? 0.19 : 0.21)}px Inter, Arial`;
      x.fillText(b === 'ark' ? '★' : info.label, px + s / 2, py + s * 0.42);
      x.font = `700 ${s * 0.16}px Inter, Arial`;
      x.fillText(info.word > 1 ? `WORD ×${info.word}` : `LETTER ×${info.letter}`, px + s / 2, py + s * 0.68);
    }
    x.strokeStyle = 'rgba(90,60,20,0.35)'; x.lineWidth = Math.max(1, s * 0.03);
    x.strokeRect(px + s * 0.04, py + s * 0.04, s * 0.92, s * 0.92);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

export function start(ctx) {
  const { table, ui } = ctx;
  const physical = table.q.physical;
  const match = ctx.match;
  const seed = match ? match.seed : (ctx.seed || (ctx.mode === 'daily' ? todayKey() : String(Math.random()).slice(2)));
  const me = match ? match.myId : 'me';
  const them = match ? match.opponentId : 'bot';
  const names = { [me]: match ? match.myName : 'You', [them]: match ? match.opponentName : 'Elder Bot' };
  const botLevel = match ? match.botLevel : (ctx.mode === 'daily' ? 'hard' : 'medium');
  const order = match ? match.order : [me, them];
  const game = new TilesGame(seed, order);
  let over = false, busy = false, turnStart = performance.now();

  table.clear();
  table.frame([0, 21, 5.3], [0, 0, -0.6], 900, 12.4);

  // ---- board ----
  const frameWood = wood(Math.min(512, table.q.texture), { light: '#7a4a26', dark: '#2f1a0b', seed: 51, stretch: 6 });
  const frameMat = physical ? new THREE.MeshPhysicalMaterial({ map: frameWood.map, roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.1 }) : new THREE.MeshStandardMaterial({ map: frameWood.map, roughness: 0.5 });
  const base = new THREE.Mesh(new RoundedBoxGeometry(N * CELL + 0.9, 0.3, N * CELL + 0.9, 3, 0.12), frameMat);
  base.position.y = 0.05;
  table.add(base);
  const top = new THREE.Mesh(new THREE.PlaneGeometry(N * CELL, N * CELL), new THREE.MeshPhysicalMaterial({ map: boardTexture(table.q.texture >= 1024 ? 1408 : 704), roughness: 0.55, clearcoat: physical ? 0.6 : 0, clearcoatRoughness: 0.3 }));
  top.rotation.x = -Math.PI / 2; top.position.y = 0.205;
  top.userData = { pick: true, kind: 'board' };
  table.add(top);

  // ---- rack ----
  const rack = makeRack(10.2, { physical, quality: table.q.texture });
  rack.scale.set(1, 1.25, 1.25);
  rack.position.set(0, 0, 7.6);
  table.add(rack);
  const RACK_SCALE = 1.28;
  const rackPos = i => [(i - 3) * 1.34, 0.5, 7.55];
  let rackTiles = [];
  let selected = null;
  let pending = []; // tiles placed this turn: { tile, r, c }
  const boardTiles = {}; // key → tile mesh

  function dealRack(animate = true) {
    rackTiles.forEach(t => table.stage.remove(t));
    rackTiles = game.racks[me].map((L, i) => {
      const t = makeTile(L, { physical });
      t.scale.setScalar(RACK_SCALE);
      t.userData.rackIndex = i;
      t.position.set(...(animate ? [rackPos(i)[0], 3, 9] : rackPos(i)));
      table.add(t);
      if (animate) table.moveTo(t, rackPos(i), 350 + i * 60, { arc: 0.6 });
      return t;
    });
    pending = []; selected = null;
    table.pickables = [...rackTiles, top];
    updatePreview();
  }
  function relayRack() { rackTiles.filter(t => !pending.some(p => p.tile === t)).forEach((t, i) => table.moveTo(t, rackPos(i), 200)); }

  function selectTile(t) {
    if (selected === t) { glow(t, null); table.moveTo(t, [t.position.x, 0.5, 7.55], 120); selected = null; return; }
    if (selected) { glow(selected, null); table.moveTo(selected, [selected.position.x, 0.5, 7.55], 120); }
    selected = t; glow(t, '#c8902f'); sfx.click();
    table.moveTo(t, [t.position.x, 1.0, 7.2], 120);
  }
  function placeAt(r, c) {
    if (!selected || game.at(r, c) || pending.some(p => p.r === r && p.c === c)) return;
    const t = selected; selected = null;
    pending.push({ tile: t, r, c });
    glow(t, '#7aa7d8');
    table.tween(220, k => t.scale.setScalar(RACK_SCALE + (1 - RACK_SCALE) * k));
    table.moveTo(t, cellPos(r, c), 220, { arc: 0.8 }).then(() => sfx.place());
    buzz(8);
    relayRack(); updatePreview();
  }
  function unplace(t) {
    pending = pending.filter(p => p.tile !== t);
    glow(t, null);
    relayRack();
    const i = rackTiles.filter(x => !pending.some(p => p.tile === x)).indexOf(t);
    table.tween(220, k => t.scale.setScalar(1 + (RACK_SCALE - 1) * k));
    table.moveTo(t, rackPos(i), 220, { arc: 0.6 });
    updatePreview();
  }
  function recall() { [...pending].forEach(p => unplace(p.tile)); }
  function shuffleRack() {
    recall();
    rackTiles.sort(() => Math.random() - 0.5).forEach((t, i) => table.moveTo(t, rackPos(i), 280, { arc: 0.7 }));
    sfx.dice();
  }

  table.onPick = (o, e, hit) => {
    if (over || busy || game.current !== me) return;
    if (o.userData.kind === 'tile') {
      if (pending.some(p => p.tile === o)) return unplace(o);
      if (rackTiles.includes(o)) return selectTile(o);
    }
    if (o.userData.kind === 'board' && hit) {
      const c = Math.round(hit.point.x / CELL + half), r = Math.round(hit.point.z / CELL + half);
      if (r >= 0 && c >= 0 && r < N && c < N) placeAt(r, c);
    }
  };

  // ---- HUD ----
  const hud = h(`<div class="screen">
    <div class="hud">
      <button class="gbtn round ivory" data-act="exit" aria-label="Leave">✕</button>
      <div class="timer" data-timer><span>—</span></div>
      <div class="spacer"></div>
      <div class="score"><small>BAG</small><span data-bag>0</span></div>
    </div>
    <div class="versus" data-vs>
      <div class="side"><b>${esc(names[me])}</b><span class="pts" data-me>0</span></div>
      <div class="vs">VS</div>
      <div class="side them"><b>${esc(names[them])}</b><span class="pts" data-them>0</span></div>
    </div>
    <div class="progress-dots"><span data-status>Your turn</span></div>
    <div class="dock">
      <button class="gbtn round sapphire" data-act="shuffle" aria-label="Shuffle">⟳</button>
      <button class="gbtn ivory small" data-act="recall">Recall</button>
      <button class="gbtn ruby small" data-act="pass">Swap / Pass</button>
      <button class="gbtn gold" data-act="play" style="min-width:110px">Play</button>
    </div>
  </div>`);
  ui.mount(hud);
  const statusEl = hud.querySelector('[data-status]'), playBtn = hud.querySelector('[data-act="play"]'), timerEl = hud.querySelector('[data-timer]');

  function updatePreview() {
    const mine = game.current === me && !over;
    playBtn.disabled = !mine || !pending.length;
    hud.querySelector('[data-act="pass"]').disabled = !mine;
    if (!pending.length) { playBtn.textContent = 'Play'; return; }
    const res = game.check(pending.map(p => ({ r: p.r, c: p.c, L: p.tile.userData.letter })), me);
    playBtn.textContent = res.ok ? `Play +${res.score}` : 'Play';
    pending.forEach(p => glow(p.tile, res.ok ? '#2e7d4f' : '#7aa7d8'));
  }
  function renderScores() {
    hud.querySelector('[data-me]').textContent = game.scores[me];
    hud.querySelector('[data-them]').textContent = game.scores[them];
    hud.querySelector('[data-bag]').textContent = game.bag.length;
    statusEl.textContent = over ? 'Game over' : game.current === me ? 'Your turn: place tiles, then Play' : `${names[them]} is thinking…`;
    if (match) match.report(game.scores[me], game.scores[them]);
  }

  // Put the opponent's (or my confirmed) tiles on the board for good.
  async function landMove(by, move) {
    if (move.type !== 'play') return;
    const flying = [];
    for (const [i, t] of move.tiles.entries()) {
      const key = t.r * N + t.c;
      let tile = by === me ? pending.find(p => p.r === t.r && p.c === t.c)?.tile : null;
      if (!tile) {
        tile = makeTile(t.L, { physical });
        tile.position.set(0, 4, -9);
        table.add(tile);
        flying.push(table.moveTo(tile, cellPos(t.r, t.c), 420 + i * 90, { arc: 2 }));
      }
      glow(tile, null);
      tile.userData.pick = false;
      boardTiles[key] = tile;
    }
    await Promise.all(flying);
    sfx.place();
  }

  async function playMine() {
    if (busy || game.current !== me) return;
    const tiles = pending.map(p => ({ r: p.r, c: p.c, L: p.tile.userData.letter }));
    const move = { type: 'play', tiles };
    const res = game.check(tiles, me);
    if (!res.ok) { sfx.bad(); buzz(30); ui.toast(res.error); return; }
    busy = true;
    game.apply(move, me);
    await landMove(me, move);
    rackTiles = rackTiles.filter(t => !pending.some(p => p.tile === t));
    rackTiles.forEach(t => table.stage.remove(t));
    if (match) match.sendMove(move);
    const r = playBtn.getBoundingClientRect();
    floatScore('+' + res.score, r.left + 20, r.top - 40);
    res.full ? (sfx.great(), ui.toast('Full Rack! +50')) : sfx.good();
    ui.toast(res.words.map(w => `${w.word} ${w.score}`).join(' · '));
    afterMove();
  }

  function passOrSwap() {
    if (busy || game.current !== me) return;
    recall();
    const canSwap = game.bag.length >= RACK;
    const s = sheet(`<h2 class="gold-text">Swap or pass</h2>
      <p class="muted">${canSwap ? 'Pick the tiles to swap for new ones from the bag, or pass this turn.' : 'The bag is nearly empty: you can only pass.'}</p>
      <div class="found" data-pick style="justify-content:center;margin-bottom:14px">${game.racks[me].map((L, i) => `<span class="chip" data-i="${i}" style="cursor:pointer;font-size:18px">${L}</span>`).join('')}</div>
      <div class="row"><button class="gbtn ivory grow" data-a="pass">Pass</button>${canSwap ? '<button class="gbtn gold grow" data-a="swap">Swap selected</button>' : ''}</div>`);
    const chosen = new Set();
    s.el.addEventListener('click', e => {
      const chip = e.target.closest('[data-i]');
      if (chip && canSwap) { const i = +chip.dataset.i; chosen.has(i) ? chosen.delete(i) : chosen.add(i); chip.classList.toggle('long', chosen.has(i)); return; }
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (!a) return;
      if (a === 'swap' && !chosen.size) return ui.toast('Pick tiles to swap');
      const move = a === 'swap' ? { type: 'swap', letters: [...chosen].map(i => game.racks[me][i]) } : { type: 'pass' };
      const res = game.apply(move, me);
      if (!res.ok) return ui.toast(res.error);
      s.close();
      if (match) match.sendMove(move);
      ui.toast(a === 'swap' ? 'Tiles swapped' : 'Passed');
      afterMove();
    });
  }

  function afterMove() {
    busy = false;
    renderScores();
    if (game.over) return finish();
    if (game.current === me) { dealRack(true); turnStart = performance.now(); }
    else { dealRack(false); updatePreview(); turnStart = performance.now(); if (!match || match.opponentIsBot) setTimeout(botTurn, 700); }
  }

  async function botTurn() {
    if (over || game.current !== them) return;
    const move = game.botMove(them, botLevel);
    const res = game.apply(move, them);
    if (!res.ok) { game.apply({ type: 'pass' }, them); return afterMove(); }
    if (match) match.sendMove(move, them);
    await landMove(them, move);
    if (move.type === 'play') ui.toast(`${names[them]}: ${res.words.map(w => w.word).join(', ')} +${res.score}`);
    else ui.toast(`${names[them]} ${move.type === 'swap' ? 'swapped tiles' : 'passed'}`);
    afterMove();
  }

  // Online: the opponent's moves arrive here.
  if (match) match.onMove(async (move, by) => {
    if (by === me || over) return;
    const res = game.apply(move, by);
    if (!res.ok) return;
    await landMove(by, move);
    if (move.type === 'play') ui.toast(`${names[them]}: ${res.words.map(w => w.word).join(', ')} +${res.score}`);
    afterMove();
  });

  hud.addEventListener('click', e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'exit') return leave();
    if (act === 'shuffle') shuffleRack();
    if (act === 'recall') recall();
    if (act === 'pass') passOrSwap();
    if (act === 'play') playMine();
  });

  // Turn clock (online and Daily): running out passes the turn.
  const timed = !!match || ctx.mode === 'daily';
  table.updaters.add(() => {
    if (!timed || over) { timerEl.querySelector('span').textContent = '∞'; return; }
    const left = TURN_MS - (performance.now() - turnStart);
    timerEl.style.setProperty('--p', Math.max(0, left / TURN_MS));
    timerEl.querySelector('span').textContent = fmtTime(left);
    timerEl.classList.toggle('low', left < 10000 && game.current === me);
    if (left <= 0 && game.current === me && !busy) { recall(); const move = { type: 'pass' }; game.apply(move, me); if (match) match.sendMove(move); ui.toast('Time up: turn passed'); afterMove(); }
  });

  dealRack(true);
  renderScores();
  if (game.current !== me && (!match || match.opponentIsBot)) setTimeout(botTurn, 900);

  function finish() {
    if (over) return;
    over = true;
    renderScores();
    const win = game.winner();
    const result = { game: 'tiles', score: game.scores[me], opponentScore: game.scores[them], won: win === me, draw: win === null, seed };
    win === me ? sfx.win() : sfx.bad();
    if (match) { match.finish(result); return; }
    const best = game.history.filter(x => x.by === me).flatMap(x => x.words).sort((a, b) => b.score - a.score)[0];
    const s = sheet(`<div class="center">
      <div class="result-medal">${win === me ? '🏆' : win === null ? '🤝' : '📜'}</div>
      <h2 class="gold-text">${win === me ? 'You win!' : win === null ? 'A draw' : names[them] + ' wins'}</h2>
      <div class="stat-row"><div><b>${game.scores[me]}</b><span>YOU</span></div><div><b>${game.scores[them]}</b><span>${esc(names[them]).toUpperCase()}</span></div><div><b>${esc(best ? best.word : '—')}</b><span>BEST WORD</span></div></div>
      <div class="row"><button class="gbtn ivory grow" data-a="lobby">Lobby</button><button class="gbtn gold grow" data-a="again">Rematch</button></div>
    </div>`, { center: true });
    s.el.addEventListener('click', e => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === 'again') { s.close(); ctx.restart(); }
      if (a === 'lobby') { s.close(); leave(); }
    });
  }
  function leave() { cleanup(); ctx.onExit(); }
  function cleanup() { over = true; table.clear(); }
  return { cleanup };
}
