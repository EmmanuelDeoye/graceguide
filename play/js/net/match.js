// Ranked matches: find an opponent near your rating, play the same game at the same time, and see
// your rating move.
//  • Matchmaking: you join /play/queue/{game}; the server (functions/play.js) pairs players whose
//    ratings are close (the window widens the longer you wait) and creates /play/matches/{id}.
//  • Nobody free within a few seconds: a computer opponent near your level steps in (clearly
//    labelled), so a match always starts quickly. Those games count at half weight.
//  • Both players get the same seed (same forts, same verses, same rhythm), with live score bars.
import { db, user, displayName, serverNow, ServerValue } from './firebase.js';
import { myRating, leagueOf, START_RATING } from './ratings.js';
import { h, esc, sheet, toast, seeded } from '../ui.js';
import { sfx } from '../engine/sound.js';

const WAIT_FOR_HUMAN_MS = 8000;
const WAIT_FOR_RESULT_MS = 200000;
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
    <div class="sheet-title">Finding a match</div>
    <p class="muted">${esc(app.games[game].name)} · looking for a player near <b>${rating}</b> (${L.name})…</p>
    <p class="muted" data-wait>0s</p>
    <button class="mbtn block" data-a="cancel">Cancel</button></div>`, { center: true, onClose: () => cancel() });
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
      s.close(true);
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
    s.close(true);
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
        players: { [u.uid]: { name: displayName() } }, createdAt: ServerValue.TIMESTAMP,
      });
      id = ref.key;
    } catch { id = null; }
  }
  if (!id) toast('Ranked servers are offline: this match is for practice.');
  const m = new Match({ id, game, seed, me: u.uid, myName: displayName(), opponentId: botId, opponentName: `${botName} (computer)`, opponentIsBot: true, botRating, ranked: !!id }, app);
  m.begin();
}

async function startHumanMatch(game, id, app) {
  const u = user();
  const snap = await db.ref(`play/matches/${id}`).once('value');
  const d = snap.val();
  if (!d) { toast('That match ended before it began'); return app.go(''); }
  const other = Object.keys(d.players).find(p => p !== u.uid);
  const m = new Match({ id, game, seed: d.seed, me: u.uid, myName: displayName(), opponentId: other, opponentName: d.players[other]?.name || 'Opponent', opponentIsBot: false, startAt: d.startAt, ranked: true }, app);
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
    this.done = false;
    active = this;
  }

  async begin() {
    this.mod = await this.app.games[this.game].load();
    this.startAt = this.startAt || serverNow() + 4000;
    await this.countdown();
    if (this.disposed) return;
    this.app.startGame(this.game, { mode: 'ranked', match: this });
    if (this.opponentIsBot) this.simulateBot();
    else if (this.ref) {
      const live = this.ref.child(`live/${this.opponentId}`);
      const cb = live.on('value', s => { const v = s.val(); if (v) { this.theirScore = v.score || 0; this.renderVersus(); } });
      this.offs.push(() => live.off('value', cb));
      const res = this.ref.child(`results/${this.opponentId}`);
      const rcb = res.on('value', s => { const v = s.val(); if (!v) return; this.theirResult = v; if (typeof v.score === 'number') { this.theirScore = v.score; this.renderVersus(); } if (v.forfeit && !this.done) { toast(`${this.opponentName} left: you win`); this.theirForfeit = true; } else if (!this.done) toast(`${this.opponentName} finished with ${v.score}`); });
      this.offs.push(() => res.off('value', rcb));
    }
  }

  countdown() {
    const def = this.mod.def;
    return new Promise(resolve => {
      const el = h(`<div class="countdown"><div class="names">${esc(this.myName)} vs ${esc(this.opponentName)}</div><div class="n" data-n>3</div>
        <div class="tip"><b>${esc(def.title)}</b><br>${esc(def.howTo.join(' '))}</div></div>`);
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
  report(score) {
    this.myScore = score;
    this.renderVersus();
    if (this.ref && !this.opponentIsBot) {
      // At most a few writes a second
      clearTimeout(this.liveTimer);
      this.liveTimer = setTimeout(() => this.ref.child(`live/${this.myId}`).set({ score: this.myScore, at: ServerValue.TIMESTAMP }).catch(() => {}), 250);
    }
  }

  // A computer opponent: it scores at a pace set by its rating, with ups and downs like a person.
  simulateBot() {
    const rnd = seeded('bot:' + this.seed);
    const skill = Math.min(1, Math.max(0, (this.botRating - 700) / 1000));
    const { typical = 1000, spread = 500 } = this.mod.BOT || {};
    this.botFinal = Math.max(0, Math.round(typical + (skill - 0.5) * spread * 1.4 + (rnd() - 0.5) * spread * 0.8));
    const duration = (this.mod.def.duration || (50 + rnd() * 70)) * 1000;
    const t0 = this.startAt;
    const step = () => {
      if (this.done || this.disposed) return;
      const k = Math.min(1, (serverNow() - t0) / duration);
      this.theirScore = Math.round(this.botFinal * Math.pow(k, 1.1) * (0.92 + rnd() * 0.08));
      this.renderVersus();
      if (k < 1) setTimeout(step, 900 + rnd() * 1600);
      else this.theirScore = this.botFinal;
    };
    setTimeout(step, 1500);
  }

  // ---- the end ----
  async finish(result) {
    if (this.done) return;
    this.done = true;
    const mine = result.score;
    const before = await myRating();
    if (this.opponentIsBot) this.theirScore = this.botFinal ?? this.theirScore;
    // Write my result first, so the other player isn't left waiting on me.
    if (this.ref) await this.ref.child(`results/${this.myId}`).set({ score: mine, opponentScore: this.theirScore, at: ServerValue.TIMESTAMP }).catch(() => {});
    if (!this.opponentIsBot && this.ref && !this.theirResult && !this.theirForfeit) await this.waitForThem(mine);
    if (this.theirResult && typeof this.theirResult.score === 'number') this.theirScore = this.theirResult.score;
    const theirs = this.theirScore;
    const outcome = this.theirForfeit ? 1 : mine > theirs ? 1 : mine < theirs ? 0 : 0.5;
    this.offs.forEach(f => f()); this.offs = [];
    this.showResult(outcome, mine, theirs, before);
  }

  waitForThem(mine) {
    return new Promise(resolve => {
      const s = sheet(`<div class="center"><div class="sheet-title">You scored ${mine}</div>
        <p class="muted">Waiting for ${esc(this.opponentName)} to finish… <b data-their>${this.theirScore}</b> so far</p></div>`, { center: true, sticky: true });
      const iv = setInterval(() => {
        const el = s.el.querySelector('[data-their]'); if (el) el.textContent = this.theirScore;
        if (this.theirResult || this.theirForfeit) { done(); }
      }, 300);
      const tm = setTimeout(() => { this.theirForfeit = !this.theirResult; done(); }, WAIT_FOR_RESULT_MS);
      const done = () => { clearInterval(iv); clearTimeout(tm); s.close(true); resolve(); };
    });
  }

  showResult(outcome, mine, theirs, before) {
    const title = outcome === 1 ? 'Victory!' : outcome === 0 ? 'Defeat' : 'Draw';
    outcome === 1 ? sfx.win() : sfx.bad();
    const s = sheet(`<div class="scroll-card"><div class="scroll-roll"></div><div class="scroll-body center">
      <div class="result-medal">${outcome === 1 ? '🏆' : outcome === 0 ? '🛡️' : '🤝'}</div>
      <div class="sheet-title">${title}</div>
      <div class="stat-row"><div><b>${mine}</b><span>YOU</span></div><div><b>${theirs}</b><span>${esc(this.opponentName).toUpperCase()}</span></div></div>
      <p data-rating class="muted">${this.ranked ? 'Updating your rating…' : 'Practice match: no rating change.'}</p>
      <div class="row"><button class="mbtn grow" data-a="lobby">Games</button><button class="mbtn gold grow" data-a="again">Rematch</button></div>
    </div><div class="scroll-roll"></div></div>`, { center: true, bare: true });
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
      el.innerHTML = `<b style="font-size:20px;color:${d >= 0 ? '#2e7d32' : '#8f1c1c'}">${d >= 0 ? '+' : ''}${d}</b> · ${L.icon} ${L.name} ${r}${leagueOf(before.rating).name !== L.name ? ` · <b>${d > 0 ? 'Promoted!' : 'Down a league'}</b>` : ''}`;
    });
  }

  leave() {
    if (!this.done && this.ref) this.ref.child(`results/${this.myId}`).set({ forfeit: true, score: this.myScore, outcome: 0, at: ServerValue.TIMESTAMP }).catch(() => {});
    this.dispose();
  }
  dispose() { this.disposed = true; this.done = true; clearTimeout(this.liveTimer); this.offs.forEach(f => f()); this.offs = []; if (active === this) active = null; }
}
