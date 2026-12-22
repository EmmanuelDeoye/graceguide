// Ranked matches: find an opponent near your rating, play, report, and see your rating move.
//  • Matchmaking: you join /play/queue/{game}; the server (functions/play.js) pairs players whose
//    ratings are close (the window widens the longer you wait) and creates /play/matches/{id}.
//  • Nobody free within a few seconds: a computer opponent near your level steps in (clearly
//    labelled), so a match always starts quickly. Those games count too, at half weight.
//  • Word Tray and Word Lab are played at the same time with live score bars; Scripture Tiles and
//    Promised Land are turn by turn, with every move sent through the match.
import { db, user, displayName, serverNow, ServerValue } from './firebase.js';
import { myRating, leagueOf, START_RATING } from './ratings.js';
import { h, esc, sheet, toast, seeded } from '../ui.js';
import { sfx } from '../engine/sound.js';

const WAIT_FOR_HUMAN_MS = 8000;
const SIMULTANEOUS = new Set(['tray', 'lab']);
const BOT_NAMES = ['Silas', 'Priscilla', 'Barnabas', 'Lydia', 'Tabitha', 'Apollos', 'Phoebe', 'Timothy', 'Junia', 'Gideon', 'Miriam', 'Caleb'];

let active = null;
export const _debug = { startBotMatch: (...a) => startBotMatch(...a) };

export async function findMatch(game, app) {
  const u = user();
  if (!u) { toast('Sign in to play ranked'); app.go(''); return; }
  if (active) active.dispose();
  const me = await myRating();
  const rating = me?.rating ?? START_RATING;
  const L = leagueOf(rating);
  let cancelled = false, queueRef = null, timer = null, unlisten = null;

  const s = sheet(`<div class="center">
    <div class="result-medal" style="--m1:${L.m1};--m2:${L.m2};animation:spinIn 1.2s infinite alternate">${L.icon}</div>
    <h2 class="gold-text">Finding a match</h2>
    <p class="muted">Looking for a player near <b>${rating}</b> (${L.name})…</p>
    <p class="muted" data-wait>0s</p>
    <button class="gbtn ivory block" data-a="cancel">Cancel</button></div>`, { center: true, onClose: () => cancel() });
  s.el.querySelector('[data-a="cancel"]').onclick = () => s.close();
  const t0 = Date.now();
  const waitEl = s.el.querySelector('[data-wait]');
  const tick = setInterval(() => { waitEl.textContent = `${Math.floor((Date.now() - t0) / 1000)}s`; }, 500);

  function cancel() {
    if (cancelled) return;
    cancelled = true;
    clearInterval(tick); clearTimeout(timer);
    if (unlisten) unlisten();
    if (queueRef) queueRef.remove().catch(() => {});
    app.go('');
  }
  function stopSearching() { clearInterval(tick); clearTimeout(timer); if (unlisten) unlisten(); if (queueRef) { queueRef.onDisconnect().cancel(); queueRef.remove().catch(() => {}); } }

  // 1. Join the queue; the server pairs us.
  let online = true;
  try {
    queueRef = db.ref(`play/queue/${game}/${u.uid}`);
    await queueRef.set({ name: displayName(), at: ServerValue.TIMESTAMP });
    queueRef.onDisconnect().remove();
    const ref = queueRef.child('matchId');
    const cb = ref.on('value', async snap => {
      const id = snap.val();
      if (!id || cancelled) return;
      stopSearching();
      s.el.parentElement.remove();
      startHumanMatch(game, id, app);
    });
    unlisten = () => ref.off('value', cb);
  } catch (e) {
    online = false;
  }

  // 2. Nobody yet: a computer opponent near my level.
  timer = setTimeout(async () => {
    if (cancelled) return;
    stopSearching();
    s.el.parentElement.remove();
    startBotMatch(game, rating, online, app);
  }, online ? WAIT_FOR_HUMAN_MS : 1200);
}

/** A computer opponent at about my level. Ranked (half weight) when the server is reachable. */
async function startBotMatch(game, rating, online, app, u = user()) {
  const rnd = Math.random;
  const botRating = Math.round(rating + (rnd() - 0.5) * 120);
  const botName = BOT_NAMES[Math.floor(rnd() * BOT_NAMES.length)];
  const botId = 'bot:' + botName.toLowerCase();
  const seed = `${game}-${Date.now().toString(36)}-${Math.floor(rnd() * 1e6)}`;
  let id = null;
  if (online) {
    try {
      const ref = db.ref('play/matches').push();
      await ref.set({
        game, seed, ranked: true, bot: { id: botId, name: botName, rating: botRating }, createdBy: u.uid,
        players: { [u.uid]: { name: displayName() } }, order: game === 'land' || game === 'tiles' ? [u.uid, botId] : null,
        createdAt: ServerValue.TIMESTAMP,
      });
      id = ref.key;
    } catch { id = null; }
  }
  if (!id) toast('Ranked servers are offline: this match is for practice.');
  const m = new Match({ id, game, seed, me: u.uid, myName: displayName(), opponentId: botId, opponentName: `${botName} (computer)`, opponentIsBot: true, botRating, order: [u.uid, botId], ranked: !!id }, app);
  m.begin();
}

async function startHumanMatch(game, id, app) {
  const u = user();
  const snap = await db.ref(`play/matches/${id}`).once('value');
  const d = snap.val();
  if (!d) { toast('That match ended before it began'); return app.go(''); }
  const other = Object.keys(d.players).find(p => p !== u.uid);
  const m = new Match({ id, game, seed: d.seed, me: u.uid, myName: displayName(), opponentId: other, opponentName: d.players[other]?.name || 'Opponent', opponentIsBot: false, order: d.order || [u.uid, other], startAt: d.startAt, ranked: true }, app);
  m.begin();
}

class Match {
  constructor(o, app) {
    Object.assign(this, o);
    this.app = app;
    this.myId = o.me;
    this.ref = o.id ? db.ref(`play/matches/${o.id}`) : null;
    this.offs = [];
    this.myScore = 0; this.theirScore = 0;
    this.botLevel = !o.botRating ? 'medium' : o.botRating < 1100 ? 'easy' : o.botRating > 1350 ? 'hard' : 'medium';
    this.done = false;
    active = this;
  }

  now() { return serverNow(); }

  async begin() {
    if (SIMULTANEOUS.has(this.game)) {
      this.startAt = this.startAt || serverNow() + 3500;
      await this.countdown();
      if (this.disposed) return;
    } else this.startAt = this.startAt || serverNow();
    this.app.startGame(this.game, { mode: 'ranked', match: this });
    if (this.opponentIsBot && SIMULTANEOUS.has(this.game)) this.simulateBot();
    if (!this.opponentIsBot && this.ref) {
      const live = this.ref.child(`live/${this.opponentId}`);
      const cb = live.on('value', s => { const v = s.val(); if (v) { this.theirScore = v.score || 0; this.renderVersus(); } });
      this.offs.push(() => live.off('value', cb));
      const res = this.ref.child(`results/${this.opponentId}`);
      const rcb = res.on('value', s => { const v = s.val(); if (v && v.forfeit && !this.done) { toast(`${this.opponentName} left: you win`); this.theirForfeit = true; } });
      this.offs.push(() => res.off('value', rcb));
    }
  }

  countdown() {
    return new Promise(resolve => {
      const el = h(`<div class="overlay center" style="background:rgba(10,6,3,0.45)"><div class="center"><div class="gold-text serif" style="font-size:22px">${esc(this.myName)} vs ${esc(this.opponentName)}</div><div class="gold-text serif" data-n style="font-size:110px;font-weight:900">3</div></div></div>`);
      document.body.appendChild(el);
      const step = () => {
        if (this.disposed) { el.remove(); return resolve(); }
        const left = Math.ceil((this.startAt - serverNow()) / 1000);
        if (left <= 0) { el.remove(); sfx.great(); return resolve(); }
        el.querySelector('[data-n]').textContent = left;
        sfx.tick();
        setTimeout(step, 250);
      };
      step();
    });
  }

  // ---- live scores ----
  attachVersus(el) {
    this.versusEl = el;
    el.classList.remove('hidden');
    el.innerHTML = `<div class="side"><b>${esc(this.myName)}</b><div class="bar"><i data-me></i></div></div>
      <div class="pts" data-mine>0</div><div class="vs">VS</div><div class="pts" data-theirs>0</div>
      <div class="side them"><b>${esc(this.opponentName)}</b><div class="bar"><i data-them></i></div></div>`;
    this.renderVersus();
  }
  renderVersus() {
    const el = this.versusEl;
    if (!el || !el.querySelector('[data-me]')) return;
    const max = Math.max(this.myScore, this.theirScore, 1);
    el.querySelector('[data-me]').style.width = (this.myScore / max * 100) + '%';
    el.querySelector('[data-them]').style.width = (this.theirScore / max * 100) + '%';
    el.querySelector('[data-mine]').textContent = this.myScore;
    el.querySelector('[data-theirs]').textContent = this.theirScore;
  }
  report(score, extra) {
    this.myScore = score;
    if (typeof extra === 'number' && !SIMULTANEOUS.has(this.game)) this.theirScore = extra; // turn games know both scores
    this.renderVersus();
    if (this.ref && !this.opponentIsBot) this.ref.child(`live/${this.myId}`).set({ score, at: ServerValue.TIMESTAMP }).catch(() => {});
  }

  // A computer opponent in a timed game: it finds words / restores the verse at a pace set by its rating.
  async simulateBot() {
    const skill = Math.min(0.85, Math.max(0.15, (this.botRating - 650) / 1200));
    const rnd = seeded('bot:' + this.seed);
    if (this.game === 'tray') {
      const { trayFor, scoreWord, TRAY_SECONDS } = await import('../games/wordtray.js');
      const round = trayFor(this.seed);
      const pool = round.answers.slice().sort((a, b) => a.length - b.length);
      const end = this.startAt + TRAY_SECONDS * 1000;
      const step = () => {
        if (this.done || this.disposed || serverNow() > end) return;
        if (pool.length && rnd() < skill + 0.1) {
          // Easier (shorter) words come first; a stronger bot also finds the long ones.
          const reach = Math.max(1, Math.floor(pool.length * (0.4 + skill * 0.6)));
          const w = pool.splice(Math.floor(rnd() * Math.min(reach, pool.length)), 1)[0];
          this.theirScore += scoreWord(w, round.word);
          this.renderVersus();
        }
        setTimeout(step, 2500 + rnd() * 4500 * (1.2 - skill));
      };
      setTimeout(step, 3000);
    } else if (this.game === 'lab') {
      const target = Math.round(900 + skill * 1700 + rnd() * 300);
      const duration = (230 - skill * 120) * 1000;
      const t0 = this.startAt;
      const step = () => {
        if (this.done || this.disposed) return;
        const k = Math.min(1, (serverNow() - t0) / duration);
        this.theirScore = Math.round(target * Math.pow(k, 1.2) / 50) * 50;
        this.renderVersus();
        if (k < 1) setTimeout(step, 1500 + rnd() * 2500);
      };
      setTimeout(step, 4000);
    }
  }

  // ---- turn-based moves ----
  sendMove(move, by = this.myId) {
    if (!this.ref || this.opponentIsBot) return;
    this.ref.child('moves').push({ by, move, at: ServerValue.TIMESTAMP }).catch(() => toast('Connection lost: your move will be sent when you are back online'));
  }
  onMove(cb) {
    if (!this.ref || this.opponentIsBot) return;
    const moves = this.ref.child('moves');
    const fn = moves.on('child_added', s => { const v = s.val(); if (v && v.by !== this.myId) cb(v.move, v.by); });
    this.offs.push(() => moves.off('child_added', fn));
  }

  // ---- the end ----
  async finish(result) {
    if (this.done) return;
    this.done = true;
    // Timed games: wait for the opponent's final score (or the bot's) before judging.
    if (SIMULTANEOUS.has(this.game) && !this.opponentIsBot && this.ref) {
      const s = await this.ref.child(`results/${this.opponentId}`).once('value');
      if (s.val() && typeof s.val().score === 'number') this.theirScore = s.val().score;
    }
    const mine = result.score, theirs = result.opponentScore ?? this.theirScore;
    const outcome = this.theirForfeit ? 1 : mine > theirs ? 1 : mine < theirs ? 0 : 0.5;
    const before = await myRating();
    if (this.ref) await this.ref.child(`results/${this.myId}`).set({ ...result, opponentScore: theirs, outcome, at: ServerValue.TIMESTAMP }).catch(() => {});
    this.offs.forEach(f => f()); this.offs = [];
    this.showResult(outcome, mine, theirs, before);
  }

  showResult(outcome, mine, theirs, before) {
    const title = outcome === 1 ? 'Victory!' : outcome === 0 ? 'Defeat' : 'Draw';
    outcome === 1 ? sfx.win() : sfx.bad();
    const s = sheet(`<div class="center">
      <div class="result-medal">${outcome === 1 ? '🏆' : outcome === 0 ? '🛡️' : '🤝'}</div>
      <h2 class="gold-text">${title}</h2>
      <div class="stat-row"><div><b>${mine}</b><span>YOU</span></div><div><b>${theirs}</b><span>${esc(this.opponentName).toUpperCase()}</span></div></div>
      <p data-rating class="muted">${this.ranked ? 'Updating your rating…' : 'Practice match: no rating change.'}</p>
      <div class="row"><button class="gbtn ivory grow" data-a="lobby">Lobby</button><button class="gbtn gold grow" data-a="again">Play again</button></div>
    </div>`, { center: true });
    s.el.addEventListener('click', e => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (!a) return;
      s.close(); this.dispose();
      this.app.go(a === 'again' ? `ranked/${this.game}` : '');
    });
    if (!this.ranked || !before) return;
    // The server updates the rating; show the change as soon as it lands.
    const ref = db.ref(`play/ratings/${this.myId}/rating`);
    const el = s.el.querySelector('[data-rating]');
    const tm = setTimeout(() => { ref.off('value', cb); el.textContent = 'Your rating will update in a moment.'; }, 9000);
    const cb = ref.on('value', snap => {
      const r = snap.val();
      if (r == null || r === before.rating) return;
      clearTimeout(tm); ref.off('value', cb);
      const d = r - before.rating, L = leagueOf(r);
      el.innerHTML = `<b style="font-size:20px;color:${d >= 0 ? '#9be3a8' : '#ff9a8a'}">${d >= 0 ? '+' : ''}${d}</b> · ${L.icon} ${L.name} ${r}${leagueOf(before.rating).name !== L.name ? ` · <b>${d > 0 ? 'Promoted!' : 'Down a league'}</b>` : ''}`;
    });
  }

  leave() {
    if (!this.done && this.ref) this.ref.child(`results/${this.myId}`).set({ forfeit: true, score: this.myScore, outcome: 0, at: ServerValue.TIMESTAMP }).catch(() => {});
    this.dispose();
  }
  dispose() { this.disposed = true; this.done = true; this.offs.forEach(f => f()); this.offs = []; if (active === this) active = null; }
}
