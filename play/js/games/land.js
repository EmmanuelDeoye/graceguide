// Promised Land on the table: a ring of carved city tiles around a parchment map, glossy pawns,
// real dice, Wells and Towers. Practice/Daily: you and up to three computer travellers.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { makeDie, dieRotationFor, makePawn } from '../engine/pieces.js';
import { parchment, wood } from '../engine/textures.js';
import { sfx, buzz } from '../engine/sound.js';
import { LandGame, SPACES, REGIONS, RING, toll, buildCost, MAX_ROUNDS } from './land-core.js';
import { h, esc, sheet, seeded, shuffleWith, todayKey } from '../ui.js';

const R = 5.3;
const PAWN_COLORS = ['#d8b13a', '#c0392b', '#2a6fdb', '#2e9b5a'];
const ICON = { start: '✡', manna: '🍞', well: '⛲', scroll: '📜', wilderness: '🏜', tithe: '🪙' };
const angleOf = i => (i / RING) * Math.PI * 2 - Math.PI / 2;
const spacePos = (i, rr = R) => [Math.cos(angleOf(i)) * rr, 0, Math.sin(angleOf(i)) * rr];

function spaceTexture(s, idx) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 320;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 320); g.addColorStop(0, '#fbf1d6'); g.addColorStop(1, '#e8d3a2');
  x.fillStyle = g; x.fillRect(0, 0, 256, 320);
  if (s.region) { x.fillStyle = REGIONS[s.region].color; x.fillRect(0, 0, 256, 74); x.fillStyle = 'rgba(255,255,255,0.25)'; x.fillRect(0, 0, 256, 26); }
  x.textAlign = 'center'; x.textBaseline = 'middle';
  if (s.kind === 'city') {
    x.fillStyle = '#2b1d10'; x.font = `800 ${s.name.length > 8 ? 36 : 42}px "Playfair Display", Georgia, serif`;
    x.fillText(s.name, 128, 150);
    x.font = '800 34px Inter, Arial'; x.fillStyle = '#6b4a20'; x.fillText(`${s.price} ⓣ`, 128, 250);
  } else {
    x.font = '96px serif'; x.fillText(ICON[s.kind] || '★', 128, 130);
    x.fillStyle = '#2b1d10'; x.font = `800 ${s.name.length > 9 ? 30 : 36}px "Playfair Display", Georgia, serif`; x.fillText(s.name, 128, 250);
  }
  x.strokeStyle = 'rgba(90,60,20,0.5)'; x.lineWidth = 6; x.strokeRect(3, 3, 250, 314);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

function centreTexture(size) {
  const base = parchment(size).image;
  const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d');
  x.drawImage(base, 0, 0);
  x.textAlign = 'center'; x.fillStyle = '#5a3a14';
  x.font = `900 ${size * 0.09}px "Playfair Display", Georgia, serif`; x.fillText('Promised Land', size / 2, size * 0.3);
  x.font = `600 ${size * 0.035}px Inter, Arial`; x.fillText('“Arise, walk through the land” · Genesis 13:17', size / 2, size * 0.37);
  // A faint compass rose.
  x.strokeStyle = 'rgba(90,58,20,0.35)'; x.lineWidth = size * 0.004;
  for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; x.beginPath(); x.moveTo(size / 2, size * 0.62); x.lineTo(size / 2 + Math.cos(a) * size * (k % 2 ? 0.08 : 0.16), size * 0.62 + Math.sin(a) * size * (k % 2 ? 0.08 : 0.16)); x.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

let questionsPromise = null;
function questions() {
  if (window.GAMES_BANK && window.GAMES_BANK.ready) return Promise.resolve(window.GAMES_BANK.battle);
  if (!questionsPromise) questionsPromise = new Promise(resolve => {
    window.addEventListener('gg-bank-ready', () => resolve(window.GAMES_BANK.battle), { once: true });
    const s = document.createElement('script'); s.src = '/play/classic/js/games-bank.js'; s.async = true;
    s.onerror = () => resolve([]);
    document.head.appendChild(s);
  });
  return questionsPromise;
}

export function start(ctx) {
  const { table, ui } = ctx;
  const physical = table.q.physical;
  const match = ctx.match;
  const seed = match ? match.seed : (ctx.seed || (ctx.mode === 'daily' ? todayKey() : String(Math.random()).slice(2)));
  const me = match ? match.myId : 'me';
  const ids = match ? match.order : ['me', 'bot1', 'bot2', 'bot3'];
  const names = match ? { [match.myId]: match.myName, [match.opponentId]: match.opponentName } : { me: 'You', bot1: 'Ruth', bot2: 'Caleb', bot3: 'Lydia' };
  const isBot = id => (match ? match.opponentIsBot && id !== me : id !== me);
  const botLevel = match ? match.botLevel : (ctx.mode === 'daily' ? 'hard' : 'medium');
  const game = new LandGame(seed, ids);
  let over = false, busy = false;
  questions(); // start loading the question bank now

  table.clear();
  table.frame([0, 15, 9.5], [0, 0, 0.4], 900, 12.6);

  // ---- board ----
  const tileGeo = new RoundedBoxGeometry(1.25, 0.22, 1.6, 3, 0.07);
  const sideWood = wood(256, { light: '#8a5a32', dark: '#3e2310', seed: 61, stretch: 4 });
  const sideMat = physical ? new THREE.MeshPhysicalMaterial({ map: sideWood.map, roughness: 0.4, clearcoat: 1 }) : new THREE.MeshStandardMaterial({ map: sideWood.map });
  const spaceMeshes = SPACES.map((s, i) => {
    const top = new THREE.MeshPhysicalMaterial({ map: spaceTexture(s, i), roughness: 0.45, clearcoat: physical ? 0.7 : 0, clearcoatRoughness: 0.2 });
    const m = new THREE.Mesh(tileGeo, [sideMat, sideMat, top, sideMat, sideMat, sideMat]);
    const [x, , z] = spacePos(i);
    m.position.set(x, 0.11, z);
    m.rotation.y = -angleOf(i) - Math.PI / 2;
    table.add(m);
    return m;
  });
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(4.15, 4.15, 0.12, 96), [sideMat, new THREE.MeshStandardMaterial({ map: centreTexture(table.q.texture >= 1024 ? 1024 : 512), roughness: 0.8 }), sideMat]);
  disc.position.y = 0.06;
  disc.rotation.y = Math.PI / 2; // the map's title reads toward the player
  table.add(disc);

  // Ownership banners and buildings sit on the inner edge of each city tile.
  const marks = {};
  function markCity(i) {
    if (marks[i]) { table.stage.remove(marks[i]); delete marks[i]; }
    const o = game.owner[i];
    if (o === undefined) return;
    const g = new THREE.Group();
    const col = PAWN_COLORS[ids.indexOf(o)];
    const mat = physical ? new THREE.MeshPhysicalMaterial({ color: col, roughness: 0.2, clearcoat: 1 }) : new THREE.MeshStandardMaterial({ color: col });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.1, 24), mat); base.position.y = 0.05; g.add(base);
    const stone = new THREE.MeshStandardMaterial({ color: '#d9c7a0', roughness: 0.9 });
    if (game.level[i] >= 1) { const well = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.07, 10, 24), stone); well.rotation.x = Math.PI / 2; well.position.set(0.32, 0.1, 0); g.add(well); }
    if (game.level[i] >= 2) {
      const tower = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.6, 0.28), stone); tower.position.set(-0.32, 0.3, 0); g.add(tower);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.3, 4), mat); roof.position.set(-0.32, 0.75, 0); roof.rotation.y = Math.PI / 4; g.add(roof);
    }
    const [x, , z] = spacePos(i, R - 1.05);
    g.position.set(x, 0.12, z);
    g.rotation.y = -angleOf(i) - Math.PI / 2;
    table.add(g);
    marks[i] = g;
  }

  // Pawns.
  const pawns = {};
  ids.forEach((id, k) => { const p = makePawn(PAWN_COLORS[k], { physical }); p.scale.setScalar(0.85); table.add(p); pawns[id] = p; placePawn(id, 0, false); });
  function pawnSpot(id, i) {
    const k = ids.indexOf(id), a = angleOf(i), off = (k - (ids.length - 1) / 2) * 0.3;
    const [x, , z] = spacePos(i, R + 0.15);
    return [x + Math.cos(a + Math.PI / 2) * off, 0.24, z + Math.sin(a + Math.PI / 2) * off];
  }
  function placePawn(id, i, animate = true) {
    const spot = pawnSpot(id, i);
    if (!animate) { pawns[id].position.set(...spot); return Promise.resolve(); }
    return table.moveTo(pawns[id], spot, 220, { arc: 0.6 });
  }
  async function walk(id, from, steps) {
    for (let s = 1; s <= steps; s++) { await placePawn(id, (from + s) % RING); sfx.click(); }
  }

  // Dice.
  const dice = [makeDie({ physical }), makeDie({ physical })];
  dice.forEach((d, k) => { d.position.set(-0.6 + k * 1.2, 0.4, 1.4); table.add(d); });
  async function rollDice(values) {
    sfx.dice();
    await Promise.all(dice.map((d, k) => {
      const target = dieRotationFor(values[k]);
      const spin = [Math.PI * 2 * (3 + k), Math.PI * 2 * 2, Math.PI * 2 * (2 + k)];
      const from = [d.rotation.x, d.rotation.y, d.rotation.z];
      const x0 = -0.6 + k * 1.2, z0 = 1.4;
      return table.tween(900, t => {
        d.position.set(x0 + Math.sin(t * 9 + k) * 0.25 * (1 - t), 0.4 + Math.abs(Math.sin(t * Math.PI * 3)) * 1.4 * (1 - t), z0 - (1 - t) * 1.5);
        d.rotation.set(from[0] + (target[0] + spin[0] - from[0]) * t, from[1] + (target[1] + spin[1] - from[1]) * t * 0.0 + target[1], from[2] + (target[2] + spin[2] - from[2]) * t);
      });
    }));
    dice.forEach((d, k) => { const t = dieRotationFor(values[k]); d.rotation.set(t[0], t[1], t[2]); });
  }

  // ---- HUD ----
  const hud = h(`<div class="screen">
    <div class="hud">
      <button class="gbtn round ivory" data-act="exit" aria-label="Leave">✕</button>
      <div class="score"><small>ROUND</small><span data-round>1/${MAX_ROUNDS}</span></div>
      <div class="spacer"></div>
      <div class="score"><small>TALENTS</small><span data-cash>0</span></div>
    </div>
    <div class="versus" data-players style="flex-wrap:wrap;gap:6px"></div>
    <div class="progress-dots"><span data-status>Your turn: roll the dice</span></div>
    <div class="dock">
      <button class="gbtn gold" data-act="roll" style="min-width:150px">🎲 Roll</button>
    </div>
  </div>`);
  ui.mount(hud);
  const rollBtn = hud.querySelector('[data-act="roll"]'), statusEl = hud.querySelector('[data-status]');
  function render() {
    hud.querySelector('[data-round]').textContent = `${Math.min(game.round, MAX_ROUNDS)}/${MAX_ROUNDS}`;
    hud.querySelector('[data-cash]').textContent = game.cash[me];
    hud.querySelector('[data-players]').innerHTML = ids.map((id, k) => `<div class="side" style="min-width:70px;flex:1 1 40%;${game.current === id ? 'outline:2px solid var(--gold);border-radius:10px;padding:2px 6px' : 'padding:2px 6px'};${game.out[id] ? 'opacity:0.4' : ''}">
      <b><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${PAWN_COLORS[k]};margin-right:4px"></span>${esc(names[id] || id)}</b><span class="pts">${game.cash[id]} ⓣ · ${Object.values(game.owner).filter(o => o === id).length} cities</span></div>`).join('');
    const mine = game.current === me && !over;
    rollBtn.disabled = !mine || busy || game.phase !== 'roll';
    statusEl.textContent = over ? 'The journey is over' : mine ? (game.phase === 'roll' ? 'Your turn: roll the dice' : 'Your move') : `${names[game.current]} is travelling…`;
    if (match) match.report(game.worth(me), game.worth(ids.find(x => x !== me)));
  }

  async function doRoll(by) {
    busy = true; render();
    const res = game.roll(by);
    if (match && by === me) match.sendMove({ roll: true });
    if (res.rested) { ui.toast(`${names[by]} rests in the wilderness`); busy = false; render(); return afterTurn(); }
    await rollDice(res.dice);
    await walk(by, res.from, res.dice[0] + res.dice[1]);
    if (res.passed) { sfx.coin(); ui.toast(`${names[by]} passed Jerusalem: +200`); }
    await handleLanding(by, res.landed);
  }

  async function handleLanding(by, landed) {
    const s = SPACES[game.pos[by]];
    if (game.phase === 'decide') {
      const d = by === me ? await askMe(game.pending) : (isBot(by) ? await botChoice(by) : null);
      if (d === null) return; // an online opponent decides on their own device
      const out = game.decide(d, by);
      if (match && by === me) match.sendMove({ decide: d });
      announce(by, out, s);
    } else announceSimple(by, landed);
    await endTurn(by);
  }

  function announce(by, out, s) {
    const who = names[by];
    if (out.type === 'claim' && out.claimed) { sfx.coin(); ui.toast(`${who} claimed ${s.name}`); markCity(game.pos[by]); }
    if (out.type === 'build' && out.built) { sfx.great(); ui.toast(`${who} built a ${out.built === 1 ? 'Well' : 'Tower'} in ${s.name}`); markCity(game.pos[by]); }
    if (out.type === 'toll') { sfx.coin(); ui.toast(`${who} paid ${out.paid} to ${names[game.owner[game.pos[by]]] || 'the owner'}${out.halved ? ' (halved!)' : ''}`); }
    if (out.type === 'scroll') ui.toast(out.amount ? `${who} answered well: +${out.amount}` : `${who} missed the scroll`);
    render();
  }
  function announceSimple(by, landed) {
    const who = names[by];
    if (landed.type === 'manna') { sfx.good(); ui.toast(`Manna! ${who} +${landed.amount}`); }
    if (landed.type === 'tithe') ui.toast(`${who} gave a tithe of ${landed.amount}`);
    if (landed.type === 'wilderness') ui.toast(`${who} is lost in the wilderness: miss a turn`);
    if (landed.type === 'well') { sfx.good(); ui.toast(`${who} drew water at Jacob's Well: +100`); }
    render();
  }

  async function endTurn(by) {
    await new Promise(r => setTimeout(r, 500));
    if (!game.over && game.current === by && game.phase === 'end') {
      game.endTurn();
      if (match && by === me) match.sendMove({ end: true });
    }
    busy = false;
    afterTurn();
  }
  function afterTurn() {
    render();
    if (game.over) return finish();
    const cur = game.current;
    if (cur !== me && isBot(cur)) setTimeout(() => doRoll(cur), 650);
  }

  async function botChoice(by) {
    await new Promise(r => setTimeout(r, 600));
    return game.botDecide(by, botLevel);
  }

  // My decisions: claim / build / toll question / scroll question.
  function askMe(pd) {
    return new Promise(async resolve => {
      const s = SPACES[game.pos[me]];
      if (pd.type === 'claim' || pd.type === 'build') {
        const cost = pd.type === 'claim' ? pd.price : pd.cost;
        const can = game.cash[me] >= cost;
        const what = pd.type === 'claim' ? `Claim <b>${esc(s.name)}</b> in ${REGIONS[s.region].name}?` : `Build a <b>${game.level[pd.space] === 0 ? 'Well' : 'Tower'}</b> in ${esc(s.name)}?`;
        const tollNow = toll(s, pd.type === 'claim' ? 0 : game.level[pd.space] + 1, false);
        const sh = sheet(`<h2 class="gold-text">${esc(s.name)}</h2><p>${what}</p><p class="muted">Cost ${cost} talents · travellers who stop here will pay you ${tollNow}+.</p>
          <div class="row"><button class="gbtn ivory grow" data-a="no">Not now</button><button class="gbtn gold grow" data-a="yes" ${can ? '' : 'disabled'}>${can ? `Pay ${cost}` : 'Not enough talents'}</button></div>`, { onClose: () => resolve(pd.type === 'claim' ? { claim: false } : { build: false }) });
        sh.el.addEventListener('click', e => { const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return; const yes = a === 'yes'; sh.el.parentElement.remove(); resolve(pd.type === 'claim' ? { claim: yes } : { build: yes }); });
        return;
      }
      const bank = await questions();
      const q = bank.length ? bank[Math.floor(seeded(`land-q:${seed}:${game.moveNo}`)() * bank.length)] : null;
      if (!q) return resolve({ answeredRight: false });
      const intro = pd.type === 'toll' ? `You owe <b>${pd.due}</b> talents to ${esc(names[pd.owner])} for staying in ${esc(s.name)}. Answer right and it's halved.` : 'An old scroll! Answer right for 150 talents.';
      const opts = shuffleWith(q.o.map((o, i) => ({ o, i })), seeded(`land-o:${seed}:${game.moveNo}`));
      const sh = sheet(`<h2 class="gold-text">${pd.type === 'toll' ? 'Toll' : 'Scroll'}</h2><p class="muted">${intro}</p><p style="font-weight:800;font-size:17px">${esc(q.q)}</p>
        ${opts.map(x => `<button class="gbtn ivory block" style="margin-bottom:8px;text-align:left" data-i="${x.i}">${esc(x.o)}</button>`).join('')}`, { center: true, parchment: false });
      let done = false;
      sh.el.addEventListener('click', e => {
        const b = e.target.closest('[data-i]'); if (!b || done) return;
        done = true;
        const right = +b.dataset.i === q.c;
        right ? sfx.good() : sfx.bad(); buzz(right ? 15 : 40);
        b.classList.remove('ivory'); b.classList.add(right ? 'gold' : 'ruby');
        if (!right) sh.el.querySelector(`[data-i="${q.c}"]`)?.classList.replace('ivory', 'gold');
        const note = document.createElement('p'); note.className = 'muted'; note.textContent = `${q.ref}: ${q.x}`; sh.el.appendChild(note);
        setTimeout(() => { sh.el.parentElement.remove(); resolve({ answeredRight: right }); }, 1600);
      });
    });
  }

  // Online: the opponent's moves (roll / decide / end) arrive in order.
  if (match) match.onMove(async (move, by) => {
    if (by === me || over) return;
    if (move.roll) { const res = game.roll(by); if (res.rested) return afterTurn(); await rollDice(res.dice); await walk(by, res.from, res.dice[0] + res.dice[1]); if (res.passed) ui.toast(`${names[by]} passed Jerusalem: +200`); if (game.phase !== 'decide') announceSimple(by, res.landed); render(); }
    if (move.decide) { const out = game.decide(move.decide, by); announce(by, out, SPACES[game.pos[by]]); }
    if (move.end) { game.endTurn(); afterTurn(); }
  });

  hud.addEventListener('click', e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'exit') return leave();
    if (act === 'roll' && game.current === me && !busy && game.phase === 'roll') doRoll(me);
  });

  render();
  afterTurn();

  function finish() {
    if (over) return;
    over = true;
    render();
    const ranking = ids.slice().sort((a, b) => game.worth(b) - game.worth(a));
    const won = ranking[0] === me;
    won ? sfx.win() : sfx.bad();
    const result = { game: 'land', score: game.worth(me), opponentScore: game.worth(ranking.find(x => x !== me)), won, seed };
    if (match) { match.finish(result); return; }
    const s = sheet(`<div class="center">
      <div class="result-medal">${won ? '👑' : '🧭'}</div>
      <h2 class="gold-text">${won ? 'You inherit the land!' : esc(names[ranking[0]]) + ' wins the journey'}</h2>
      ${ranking.map((id, k) => `<div class="row" style="margin:6px 0"><b style="width:24px">${k + 1}.</b><span class="grow">${esc(names[id])}</span><b>${game.worth(id)} ⓣ</b></div>`).join('')}
      <p class="muted">Worth = talents + the cities you hold and what you built on them.</p>
      <div class="row"><button class="gbtn ivory grow" data-a="lobby">Lobby</button><button class="gbtn gold grow" data-a="again">New journey</button></div>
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
