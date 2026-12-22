// GraceGuide Play: the lobby, settings, sign-in and the router that starts each game on the 3D table.
import { Table, QUALITY, savedQualityChoice, resolveQuality } from './engine/scene.js';
import { soundOn, setSound, sfx } from './engine/sound.js';
import { onUser, user, displayName, signInWithGoogle, signInWithEmail, signOut } from './net/firebase.js';
import { $, h, esc, toast, sheet } from './ui.js';

export const VERSION = '2.0.0';

const table = new Table($('#scene'));
const uiRoot = $('#ui');
const screenHost = $('#screen');

export const ui = {
  toast,
  mount(el) { screenHost.replaceChildren(el); },
};

// ---------- games ----------
// Each game module exports start(ctx) → { cleanup }. Loaded on demand so the lobby opens fast.
const GAMES = {
  tray:  { name: 'Word Tray', cls: 'tray', art: '🪵', blurb: 'Seven ivory tiles, ninety seconds. Spell every Bible word you can.', load: () => import('./games/wordtray.js') },
  lab:   { name: 'Word Lab', cls: 'lab', art: '⚗️', blurb: 'Bubble the flasks to unscramble words, then rebuild the verse.', load: () => import('./games/wordlab.js') },
  tiles: { name: 'Scripture Tiles', cls: 'tiles', art: '🔤', blurb: 'Lay tiles on the board to cross Bible words. Head to head.', load: () => import('./games/tiles.js') },
  land:  { name: 'Promised Land', cls: 'land', art: '🎲', blurb: 'Journey through the Bible lands, claim cities and build them up.', load: () => import('./games/land.js') },
};
let running = null;

async function startGame(id, opts = {}) {
  const g = GAMES[id];
  if (!g) return go('');
  stopGame();
  let mod;
  try { mod = await g.load(); } catch (e) { console.error(e); toast('That game is still being built.'); return go(''); }
  const ctx = {
    table, ui, mode: opts.mode || 'practice', seed: opts.seed, match: opts.match,
    onExit: () => { if (opts.match) opts.match.leave(); go(''); },
    restart: () => startGame(id, { mode: opts.mode }),
  };
  running = mod.start(ctx);
}
function stopGame() { if (running) { running.cleanup(); running = null; } }

// ---------- router ----------
function go(path) { if (location.hash !== '#/' + path) location.hash = '#/' + path; else route(); }
function route() {
  document.querySelectorAll('.overlay').forEach(o => o.remove()); // a result card never outlives its game
  const [first, second, third] = location.hash.replace(/^#\/?/, '').split('/');
  if (GAMES[first]) return startGame(first, { mode: second || 'practice', seed: third });
  if (first === 'ranked' && GAMES[second]) return import('./net/match.js').then(m => m.findMatch(second, { table, ui, startGame, go })).catch(e => { console.error(e); toast('Ranked play is not available right now.'); go(''); });
  stopGame();
  lobby();
}
window.addEventListener('hashchange', route);

// ---------- lobby ----------
function lobby() {
  table.clear();
  table.frame([0, 9.5, 8.5], [0, 0, 0.6], 1200);
  showcase();
  const signedIn = !!user();
  const el = h(`<div class="screen"><div class="scroll">
    <div class="lobby-hero"><h1 class="gold-text serif">Choose your game</h1><p>Every word, every city, every verse leads back to Scripture.</p></div>
    <div class="panel ranked-card" data-act="ranked">
      <div class="league-medal" data-medal>🏆</div>
      <div class="meta"><b data-league>Ranked season</b><span data-rating>${signedIn ? 'Play ranked to earn your league' : 'Sign in to play ranked'}</span></div>
      <button class="gbtn gold small" data-act="ranked">Play ranked</button>
    </div>
    <div class="shelf">
      ${Object.entries(GAMES).map(([id, g]) => `<div class="box ${g.cls}" data-game="${id}">
        <div class="art">${g.art}</div><h3>${esc(g.name)}</h3><p>${esc(g.blurb)}</p></div>`).join('')}
    </div>
    <div class="section-title gold-text">Classics</div>
    <div class="shelf">
      <a class="box classic" href="/play/classic/" style="text-decoration:none;color:inherit"><div class="art">📖</div><h3>Classic games</h3><p>Emoji, Wordle, Who Am I?, Bible or Not? and Bible Battle, with your XP and badges.</p></a>
    </div>
  </div></div>`);
  ui.mount(el);
  el.addEventListener('click', e => {
    const gameEl = e.target.closest('[data-game]');
    if (gameEl) { sfx.click(); return chooseMode(gameEl.dataset.game); }
    if (e.target.closest('[data-act="ranked"]')) { sfx.click(); return chooseRanked(); }
  });
  import('./net/ratings.js').then(m => m.fillRankedCard(el)).catch(() => {});
  // Real 3D box art (not on Low graphics, to spare older phones).
  if (table.qualityName !== 'low') import('./engine/thumbs.js').then(m => m.boxArt()).then(art => {
    el.querySelectorAll('[data-game]').forEach(b => { const src = art[b.dataset.game]; if (src) b.querySelector('.art').innerHTML = `<img src="${src}" alt="" style="width:100%;height:100%;object-fit:contain">`; });
  }).catch(() => {});
}

function chooseMode(id) {
  const g = GAMES[id];
  const s = sheet(`<h2 class="gold-text">${esc(g.name)}</h2><p class="muted">${esc(g.blurb)}</p>
    <div class="row"><button class="gbtn ivory grow" data-m="practice">Practice</button><button class="gbtn sapphire grow" data-m="daily">Daily</button></div>
    <button class="gbtn gold block" data-m="ranked">Ranked match</button>
    <p class="muted" style="margin-top:10px">Ranked: you're matched with a player near your level. Win to climb from Bronze to Glory.</p>`);
  s.el.addEventListener('click', e => {
    const m = e.target.closest('[data-m]')?.dataset.m;
    if (!m) return;
    s.close();
    if (m === 'ranked') { if (!user()) return signInSheet('Sign in to play ranked.'); return go(`ranked/${id}`); }
    go(`${id}/${m}`);
  });
}

function chooseRanked() {
  if (!user()) return signInSheet('Sign in to play ranked.');
  const s = sheet(`<h2 class="gold-text">Ranked match</h2><p class="muted">Pick a game. We'll find you an opponent near your level in seconds.</p>
    <div class="shelf">${Object.entries(GAMES).map(([id, g]) => `<div class="box ${g.cls}" data-game="${id}" style="min-height:120px"><div class="art" style="height:48px;font-size:32px">${g.art}</div><h3>${esc(g.name)}</h3></div>`).join('')}</div>`);
  s.el.addEventListener('click', e => { const id = e.target.closest('[data-game]')?.dataset.game; if (id) { s.close(); go(`ranked/${id}`); } });
}

// A few tiles and a die resting on the table behind the lobby.
let showcaseOn = false;
async function showcase() {
  if (showcaseOn) return;
  showcaseOn = true;
  const { makeTile, makeDie } = await import('./engine/pieces.js');
  showcaseOn = false;
  if (running) return;
  const physical = table.q.physical;
  [['G', -2.6, 0.4, 0.3], ['R', -1.5, 0.9, -0.2], ['A', -0.4, 0.5, 0.15], ['C', 0.7, 1.0, -0.1], ['E', 1.8, 0.6, 0.25]].forEach(([L, x, z, r], i) => {
    const t = makeTile(L, { physical });
    t.position.set(x, 4 + i, z); t.rotation.y = r;
    table.add(t);
    table.moveTo(t, [x, 0.15, z], 700 + i * 120);
  });
  const die = makeDie({ physical });
  die.position.set(3.4, 0.4, 1.4); die.rotation.set(0.3, 0.6, 0);
  table.add(die);
  table.updaters.add((dt, t) => { die.rotation.y += dt * 0.4; });
}

// ---------- top bar ----------
function topbar() {
  const bar = h(`<div class="topbar">
    <div class="brand"><span class="gold-text">GraceGuide</span><small class="gold-text">PLAY</small></div>
    <button class="player-chip" data-act="me"><div class="avatar" data-av>?</div><div class="who"><b data-name>Guest</b><span data-sub>Tap to sign in</span></div></button>
    <button class="gbtn round ivory" data-act="settings" aria-label="Settings">⚙</button>
  </div>`);
  bar.addEventListener('click', e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'settings') settingsSheet();
    if (act === 'me') user() ? accountSheet() : signInSheet();
  });
  uiRoot.prepend(bar);
  onUser(u => {
    const name = displayName();
    bar.querySelector('[data-name]').textContent = name;
    bar.querySelector('[data-av]').textContent = u ? name[0].toUpperCase() : '?';
    bar.querySelector('[data-sub]').textContent = u ? 'Signed in' : 'Tap to sign in';
    if (u) import('./net/ratings.js').then(m => m.myRating().then(r => { if (r) bar.querySelector('[data-sub]').textContent = `${r.league} · ${r.rating}`; })).catch(() => {});
    if (!running && !location.hash.replace(/^#\/?/, '')) lobby();
  });
}

// ---------- sheets ----------
function settingsSheet() {
  const choice = savedQualityChoice();
  const s = sheet(`<h2 class="gold-text">Settings</h2>
    <div class="muted" style="margin-bottom:8px">Graphics <span data-now>(now: ${QUALITY[resolveQuality(choice)].label})</span></div>
    <div class="seg" data-seg="q">${['auto', 'low', 'medium', 'high'].map(v => `<button data-v="${v}" class="${v === choice ? 'on' : ''}">${v === 'auto' ? 'Auto' : QUALITY[v].label}</button>`).join('')}</div>
    <p class="muted">Low turns off shadows, reflections and glow for older phones and saves battery. Auto picks for your device and steps down if it slows.</p>
    <div class="muted" style="margin:16px 0 8px">Sound and vibration</div>
    <div class="seg" data-seg="s"><button data-v="on" class="${soundOn() ? 'on' : ''}">On</button><button data-v="off" class="${soundOn() ? '' : 'on'}">Off</button></div>
    <div class="row" style="margin-top:18px"><a class="gbtn ivory grow" href="/" style="text-align:center;text-decoration:none">Open GraceGuide</a></div>
    <p class="muted center">GraceGuide Play ${VERSION}</p>`);
  s.el.addEventListener('click', e => {
    const b = e.target.closest('[data-v]'); if (!b) return;
    const seg = b.parentElement;
    seg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    if (seg.dataset.seg === 'q') { table.setQuality(b.dataset.v); s.el.querySelector('[data-now]').textContent = `(now: ${QUALITY[table.qualityName].label})`; }
    else { setSound(b.dataset.v === 'on'); sfx.click(); }
  });
}

export function signInSheet(reason = 'Sign in with your GraceGuide account.') {
  const s = sheet(`<h2 class="gold-text">Sign in</h2><p class="muted">${esc(reason)} Your XP, badges and Brethren are the same as in GraceGuide.</p>
    <button class="gbtn ivory block" data-a="google">Continue with Google</button>
    <div class="muted center" style="margin:12px 0">or</div>
    <input class="field" type="email" placeholder="Email" autocomplete="email" data-email>
    <input class="field" type="password" placeholder="Password" autocomplete="current-password" data-pass>
    <button class="gbtn gold block" data-a="email">Sign in</button>
    <p class="muted center">New here? <a href="/" style="color:var(--gold)">Create your account in GraceGuide</a>.</p>`);
  s.el.addEventListener('click', async e => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    try {
      if (a === 'google') { await signInWithGoogle(); s.close(); toast('Welcome!'); }
      if (a === 'email') { await signInWithEmail(s.el.querySelector('[data-email]').value.trim(), s.el.querySelector('[data-pass]').value); s.close(); toast('Welcome back!'); }
    } catch (err) { toast(err.code === 'auth/popup-closed-by-user' ? 'Sign-in was closed.' : 'Could not sign in. Check your details.'); }
  });
}

function accountSheet() {
  const s = sheet(`<h2 class="gold-text">${esc(displayName())}</h2><div data-stats class="muted">Loading your rating…</div>
    <div class="row"><button class="gbtn ivory grow" data-a="out">Sign out</button></div>`);
  import('./net/ratings.js').then(m => m.statsHtml().then(html => { s.el.querySelector('[data-stats]').innerHTML = html; })).catch(() => { s.el.querySelector('[data-stats]').textContent = ''; });
  s.el.addEventListener('click', async e => { if (e.target.closest('[data-a="out"]')) { await signOut(); s.close(); toast('Signed out'); } });
}

// ---------- start ----------
if (new URLSearchParams(location.search).has('debug')) window.__ggplay = { table, ui, startGame, go };
topbar();
route();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/play/sw.js', { scope: '/play/' }).catch(() => {});
