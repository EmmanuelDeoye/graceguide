// GracePlay: the marble hall (lobby), settings, sign-in and the router that starts each game.
import { Stage, QUALITY, savedQualityChoice, resolveQuality } from './engine/stage.js';
import { paintTextures } from './engine/art.js';
import { soundOn, setSound, sfx } from './engine/sound.js';
import { onUser, user, displayName, signInWithGoogle, signInWithEmail, signOut } from './net/firebase.js';
import { $, h, esc, toast, sheet, todayKey, seeded } from './ui.js';

export const VERSION = '3.0.0';

const stage = new Stage($('#stage'));
paintTextures(stage.qualityName);
const screenHost = $('#screen');
export const ui = { toast, sheet, mount(el) { screenHost.replaceChildren(el); } };

// ---------- the games ----------
export const GAMES = {
  sling:   { name: "David's Sling", tag: 'Aim · fling · topple', icon: '🪨', blurb: 'Fling stones at the Philistine forts. Every bronze helmet you bring down uncovers the verse.', load: () => import('./games/sling.js') },
  runner:  { name: 'Red Sea Run', tag: 'Dash · dodge · spell', icon: '🌊', blurb: 'Race between the walls of water. Leap rocks, dodge chariots and catch letters to spell the words.', load: () => import('./games/runner.js') },
  babel:   { name: 'Tower of Babel', tag: 'Time · stack · climb', icon: '🏛️', blurb: 'Drop the swinging stones and stack them true. Each stone bears God\'s name in another tongue.', load: () => import('./games/babel.js') },
  jericho: { name: 'Jericho Trumpets', tag: 'Rhythm · seven laps', icon: '📯', blurb: 'Blow the ram\'s horns in time with the drum. Keep the rhythm for seven laps and the walls fall.', load: () => import('./games/jericho.js') },
  scribe:  { name: "Scribe's Duel", tag: 'Verses · race · 1v1', icon: '🪶', blurb: 'Tap the scattered words in order and the quill writes the verse. Five verses, head to head.', load: () => import('./games/scribe.js') },
  pairs:   { name: 'Two by Two', tag: 'Match · combo · flood', icon: '🦁', blurb: 'Tap matching animals to send them into the ark before the flood rises over the herd.', load: () => import('./games/pairs.js') },
  manna:   { name: 'Manna Fall', tag: 'Catch · in order', icon: '🧺', blurb: 'Words fall like manna at dawn. Catch the next word of the verse; a wrong word costs a heart.', load: () => import('./games/manna.js') },
  torches: { name: "Gideon's Torches", tag: 'Watch · remember', icon: '🔥', blurb: 'Jars break to show their torches. Repeat the pattern as it grows longer and faster.', load: () => import('./games/torches.js') },
};
const IDS = Object.keys(GAMES);
const dailyGame = () => IDS[Math.floor(seeded('daily-' + todayKey())() * IDS.length)];

let running = null;
async function startGame(id, opts = {}) {
  const g = GAMES[id];
  if (!g) return go('');
  stopGame();
  let mod;
  try { mod = await g.load(); } catch (e) { console.error(e); toast('Could not load that game. Check your connection.'); return go(''); }
  document.body.classList.add('in-game');
  const ctx = {
    stage, ui, mode: opts.mode || 'practice', seed: opts.seed, match: opts.match,
    onExit: () => { if (opts.match) opts.match.leave(); go(''); },
    restart: mode => { go(`${id}/${mode || 'practice'}/${Date.now().toString(36)}`); },
  };
  running = mod.start(ctx);
}
function stopGame() { if (running) { running.cleanup(); running = null; } document.body.classList.remove('in-game'); }

// ---------- router ----------
function go(path) { if (location.hash !== '#/' + path) location.hash = '#/' + path; else route(); }
function route() {
  document.querySelectorAll('.overlay').forEach(o => o.remove()); // a card never outlives its screen
  const [first, second] = location.hash.replace(/^#\/?/, '').split('/');
  if (GAMES[first]) return startGame(first, { mode: second === 'daily' ? 'daily' : 'practice' });
  if (first === 'ranked' && GAMES[second]) {
    return import('./net/match.js').then(m => m.findMatch(second, { stage, ui, startGame, go, games: GAMES })).catch(e => { console.error(e); toast('Ranked play is not available right now.'); go(''); });
  }
  stopGame();
  lobby();
}
window.addEventListener('hashchange', route);

// ---------- the marble hall ----------
let thumbsReady = null;
function lobby() {
  const signedIn = !!user();
  const today = dailyGame();
  const el = h(`<div class="screen hall"><div class="hall-scroll">
    <section class="hero">
      <div class="scroll-banner"><div class="roll l"></div><div class="banner-body">
        <div class="eyebrow">Today's challenge</div>
        <div class="banner-title">${esc(GAMES[today].name)}</div>
        <p>${esc(GAMES[today].blurb)}</p>
        <button class="mbtn gold" data-daily="${today}">${dailyDoneText(today)}</button>
      </div><div class="roll r"></div></div>
    </section>
    <section class="slab ranked" data-act="ranked">
      <div class="medal" data-medal>🏆</div>
      <div class="meta"><b data-league>Ranked season</b><span data-rating>${signedIn ? 'Win matches to climb from Bronze to Glory' : 'Sign in to play ranked matches'}</span></div>
      <button class="mbtn verde small" data-act="ranked">Ranked</button>
    </section>
    <h2 class="carved">The Games</h2>
    <section class="arches">
      ${IDS.map(id => `<button class="arch" data-game="${id}">
        <div class="arch-window"><div class="arch-art" data-thumb="${id}"><span>${GAMES[id].icon}</span></div></div>
        <div class="arch-name">${esc(GAMES[id].name)}</div>
        <div class="arch-tag">${esc(GAMES[id].tag)}</div>
        <div class="arch-best" data-best="${id}"></div>
      </button>`).join('')}
    </section>
    <h2 class="carved">The Archive</h2>
    <a class="slab classic" href="/play/classic/">
      <div class="medal small">📜</div>
      <div class="meta"><b>Classic games</b><span>Emoji, Wordle, Who Am I?, Bible or Not? and Bible Battle, with your XP and badges.</span></div>
    </a>
    <p class="footnote"><a href="/">Open GraceGuide</a> · GracePlay ${VERSION}</p>
  </div></div>`);
  ui.mount(el);
  el.querySelectorAll('[data-best]').forEach(b => { const v = Number(localStorage.getItem('graceplay.best.' + b.dataset.best) || 0); if (v) b.textContent = `Best ${v}`; });
  el.addEventListener('click', e => {
    const d = e.target.closest('[data-daily]');
    if (d) { sfx.click(); return go(`${d.dataset.daily}/daily`); }
    const gameEl = e.target.closest('[data-game]');
    if (gameEl) { sfx.click(); return chooseMode(gameEl.dataset.game); }
    if (e.target.closest('[data-act="ranked"]')) { sfx.click(); return chooseRanked(); }
  });
  import('./net/ratings.js').then(m => m.fillRankedCard(el)).catch(() => {});
  paintThumbs(el);
}
function dailyDoneText(id) { const v = localStorage.getItem(`graceplay.daily.${id}.${todayKey()}`); return v ? `Done today: ${v} · Play again` : 'Play today\'s challenge'; }

// Paint a still of each game for its arch (from the game's own drawing code).
async function paintThumbs(el) {
  thumbsReady = thumbsReady || makeThumbs();
  const thumbs = await thumbsReady;
  // The lobby may have been redrawn meanwhile (sign-in): fill whichever hall is showing now.
  const hall = document.querySelector('.hall') || el;
  hall.querySelectorAll('[data-thumb]').forEach(a => { const src = thumbs[a.dataset.thumb]; if (src) a.innerHTML = `<img src="${src}" alt="">`; });
}
async function makeThumbs() {
  const thumbs = {};
  const { FX } = await import('./engine/fx.js');
  const { audioNow } = await import('./engine/sound.js');
  for (const id of IDS) {
    try {
      const mod = await GAMES[id].load();
      // Each game may ask for a wider scene and a crop of it (v), and set up a lively moment (thumb).
      const v = mod.def.thumbView || { W: 300, H: 380, x: 0, y: 70, w: 300, h: 310 };
      const c = document.createElement('canvas'); c.width = v.W; c.height = v.H;
      const ctx = c.getContext('2d');
      const fake = { W: v.W, H: v.H, q: { label: '', dpr: 1, particles: 0.6, glow: false, ambient: false } };
      const g = { W: v.W, H: v.H, t: 2.4, score: 0, lives: 3, running: true, ended: false, thumb: true, rnd: seeded('thumb-' + id), stage: { ctx, q: fake.q, W: v.W, H: v.H }, fx: new FX(fake), sfx: new Proxy({}, { get: () => () => {} }), buzz() {}, info() {}, add() {}, hit() {}, over() {}, get q() { return fake.q; } };
      mod.def.init(g);
      g.t0 = audioNow() - 12;
      mod.def.thumb && mod.def.thumb(g);
      mod.def.draw(g, ctx);
      const out = document.createElement('canvas'); out.width = 300; out.height = 310;
      out.getContext('2d').drawImage(c, v.x, v.y, v.w, v.h, 0, 0, 300, 310);
      thumbs[id] = out.toDataURL('image/jpeg', 0.84);
    } catch (e) { console.warn('thumb', id, e); }
  }
  return thumbs;
}

function chooseMode(id) {
  const g = GAMES[id];
  const s = sheet(`<div class="sheet-title">${esc(g.name)}</div><p class="muted">${esc(g.blurb)}</p>
    <div class="row"><button class="mbtn grow" data-m="practice">Practice</button><button class="mbtn grow" data-m="daily">Daily</button></div>
    <button class="mbtn gold block" data-m="ranked">Ranked match</button>
    <p class="muted small">Ranked: you're matched with a player near your level and you both play the same game at the same time. Win to climb from Bronze to Glory.</p>`);
  s.el.addEventListener('click', e => {
    const m = e.target.closest('[data-m]')?.dataset.m;
    if (!m) return;
    s.close();
    sfx.click();
    if (m === 'ranked') { if (!user()) return signInSheet('Sign in to play ranked.'); return go(`ranked/${id}`); }
    go(`${id}/${m}`);
  });
}

function chooseRanked() {
  if (!user()) return signInSheet('Sign in to play ranked.');
  const s = sheet(`<div class="sheet-title">Ranked match</div><p class="muted">Pick a game. We'll find an opponent near your level in seconds.</p>
    <div class="pick">${IDS.map(id => `<button class="mbtn" data-game="${id}"><span>${GAMES[id].icon}</span> ${esc(GAMES[id].name)}</button>`).join('')}</div>`);
  s.el.addEventListener('click', e => { const id = e.target.closest('[data-game]')?.dataset.game; if (id) { s.close(); go(`ranked/${id}`); } });
}

// ---------- top bar ----------
function topbar() {
  const bar = h(`<header class="topbar">
    <div class="plaque"><span class="logo">GracePlay</span></div>
    <button class="seal-chip" data-act="me"><div class="seal" data-av>?</div><div class="who"><b data-name>Guest</b><span data-sub>Tap to sign in</span></div></button>
    <button class="mbtn round" data-act="settings" aria-label="Settings">⚙</button>
  </header>`);
  bar.addEventListener('click', e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'settings') settingsSheet();
    if (act === 'me') user() ? accountSheet() : signInSheet();
  });
  $('#ui').prepend(bar);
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
  const s = sheet(`<div class="sheet-title">Settings</div>
    <div class="label">Graphics <span data-now>(now: ${QUALITY[resolveQuality(choice)].label})</span></div>
    <div class="seg" data-seg="q">${['auto', 'low', 'medium', 'high'].map(v => `<button data-v="${v}" class="${v === choice ? 'on' : ''}">${v === 'auto' ? 'Auto' : QUALITY[v].label}</button>`).join('')}</div>
    <p class="muted small">Low draws fewer pixels and effects for older phones and saves battery. Auto picks for your device and steps down by itself if a game slows.</p>
    <div class="label">Sound and vibration</div>
    <div class="seg" data-seg="s"><button data-v="on" class="${soundOn() ? 'on' : ''}">On</button><button data-v="off" class="${soundOn() ? '' : 'on'}">Off</button></div>
    <div class="row" style="margin-top:18px"><a class="mbtn grow" href="/">Open GraceGuide</a></div>
    <p class="muted center small">GracePlay ${VERSION} · from GraceGuide</p>`);
  s.el.addEventListener('click', e => {
    const b = e.target.closest('[data-v]'); if (!b) return;
    const seg = b.parentElement;
    seg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    if (seg.dataset.seg === 'q') { stage.setQuality(b.dataset.v); s.el.querySelector('[data-now]').textContent = `(now: ${QUALITY[stage.qualityName].label})`; }
    else { setSound(b.dataset.v === 'on'); sfx.click(); }
  });
}

export function signInSheet(reason = 'Sign in with your GraceGuide account.') {
  const s = sheet(`<div class="sheet-title">Sign in</div><p class="muted">${esc(reason)} It's the same account as GraceGuide.</p>
    <button class="mbtn block" data-a="google">Continue with Google</button>
    <div class="muted center" style="margin:12px 0">or</div>
    <input class="field" type="email" placeholder="Email" autocomplete="email" data-email>
    <input class="field" type="password" placeholder="Password" autocomplete="current-password" data-pass>
    <button class="mbtn gold block" data-a="email">Sign in</button>
    <p class="muted center small">New here? <a href="/">Create your account in GraceGuide</a>.</p>`);
  s.el.addEventListener('click', async e => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    try {
      if (a === 'google') { await signInWithGoogle(); s.close(); toast('Welcome!'); }
      if (a === 'email') { await signInWithEmail(s.el.querySelector('[data-email]').value.trim(), s.el.querySelector('[data-pass]').value); s.close(); toast('Welcome back!'); }
    } catch (err) { toast(err.code === 'auth/popup-closed-by-user' ? 'Sign-in was closed.' : 'Could not sign in. Check your details.'); }
  });
}

function accountSheet() {
  const s = sheet(`<div class="sheet-title">${esc(displayName())}</div><div data-stats class="muted">Loading your rating…</div>
    <div class="row" style="margin-top:14px"><button class="mbtn grow" data-a="out">Sign out</button></div>`);
  import('./net/ratings.js').then(m => m.statsHtml().then(html => { s.el.querySelector('[data-stats]').innerHTML = html; })).catch(() => { s.el.querySelector('[data-stats]').textContent = ''; });
  s.el.addEventListener('click', async e => { if (e.target.closest('[data-a="out"]')) { await signOut(); s.close(); toast('Signed out'); } });
}

// ---------- start ----------
if (new URLSearchParams(location.search).has('debug')) window.__graceplay = { stage, ui, startGame, go, GAMES };
topbar();
route();
setTimeout(() => $('#boot')?.classList.add('gone'), 250);
setTimeout(() => $('#boot')?.remove(), 1200);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/play/sw.js', { scope: '/play/' }).catch(() => {});
