/* ============================================
   GraceGuide Play — ranked matches (functions/play.js)

   playMatchmaker  — someone joins /play/queue/{game}/{uid}: pair them with a waiting player
                     whose rating is close (the window widens the longer they wait) and create
                     /play/matches/{id} for both.
   playRateMatch   — a player reports /play/matches/{id}/results/{uid}: once the match is settled,
                     update both ratings (Elo), leagues and this week's season points.
                     Ratings live at /play/ratings/{uid} and only this server writes them.
   ============================================ */
const functions = require('firebase-functions/v1');
const admin = require('firebase-admin');

const REGION = 'europe-west1';
const START_RATING = 1000;
const K_HUMAN = 32;
const K_BOT = 16;            // games against the computer count at half weight
const BASE_WINDOW = 150;     // rating gap allowed at once…
const WINDOW_PER_SEC = 25;   // …widening by this much every second of waiting
const QUEUE_STALE_MS = 60 * 1000;
// GracePlay 3: every game is played by both players at the same time on the same seed.
const GAMES = ['sling', 'runner', 'babel', 'jericho', 'scribe', 'pairs', 'manna', 'torches'];
const TURN_GAMES = new Set();
// The highest score a real round can reach (anything above is rejected as tampering).
const MAX_SCORE = { sling: 15000, runner: 15000, babel: 20000, jericho: 60000, scribe: 3000, pairs: 30000, manna: 15000, torches: 20000 };

const db = () => admin.database();
const expected = (a, b) => 1 / (1 + Math.pow(10, (b - a) / 400));
const LEAGUES = [['Glory', 1700], ['Ruby', 1550], ['Sapphire', 1400], ['Gold', 1250], ['Silver', 1100], ['Bronze', 0]];
const leagueOf = r => LEAGUES.find(([, min]) => r >= min)[0];

function seasonId(d = new Date()) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = t.getUTCFullYear();
  const week = Math.ceil(((t - Date.UTC(y, 0, 1)) / 86400000 + 1) / 7);
  return `${y}-W${String(week).padStart(2, '0')}`;
}

async function ratingOf(uid) {
  const v = (await db().ref(`play/ratings/${uid}/rating`).once('value')).val();
  return typeof v === 'number' ? v : START_RATING;
}

exports.playMatchmaker = functions.region(REGION).database.ref('/play/queue/{game}/{uid}').onCreate(async (snap, ctx) => {
  const { game, uid } = ctx.params;
  if (!GAMES.includes(game)) return snap.ref.remove();
  const myRating = await ratingOf(uid);
  const queueRef = db().ref(`play/queue/${game}`);
  const waiting = (await queueRef.once('value')).val() || {};
  const now = Date.now();
  // The closest waiting player inside the window (the older their entry, the wider their window).
  let best = null;
  for (const [other, entry] of Object.entries(waiting)) {
    if (other === uid || !entry || entry.matchId || now - (entry.at || 0) > QUEUE_STALE_MS) continue;
    const r = await ratingOf(other);
    const window = BASE_WINDOW + WINDOW_PER_SEC * Math.max(0, (now - (entry.at || now)) / 1000);
    const gap = Math.abs(r - myRating);
    if (gap <= window && (!best || gap < best.gap)) best = { other, gap, name: entry.name };
  }
  if (!best) return null;

  // Claim the other player atomically, so two newcomers can't both take them.
  const matchRef = db().ref('play/matches').push();
  const claimed = await queueRef.child(`${best.other}/matchId`).transaction(cur => (cur ? undefined : matchRef.key));
  if (!claimed.committed) return null;
  const order = Math.random() < 0.5 ? [uid, best.other] : [best.other, uid];
  await matchRef.set({
    game, ranked: true,
    seed: `${game}-${matchRef.key}`,
    players: { [uid]: { name: snap.val().name || 'Player' }, [best.other]: { name: best.name || 'Player' } },
    order: TURN_GAMES.has(game) ? order : null,
    createdAt: admin.database.ServerValue.TIMESTAMP,
    startAt: now + 4000,
  });
  await queueRef.child(`${uid}/matchId`).set(matchRef.key);
  return null;
});

exports.playRateMatch = functions.region(REGION).database.ref('/play/matches/{id}/results/{uid}').onCreate(async (snap, ctx) => {
  const { id } = ctx.params;
  const matchRef = db().ref(`play/matches/${id}`);
  const m = (await matchRef.once('value')).val();
  if (!m || !m.ranked || m.rated) return null;
  const humans = Object.keys(m.players || {});
  const results = m.results || {};
  const game = m.game;
  const valid = r => r && (r.forfeit || (typeof r.score === 'number' && r.score >= -1000 && r.score <= (MAX_SCORE[game] || 0)));

  // Against the computer: one human, rated at half weight against the bot's rating.
  if (m.bot) {
    // Only the player who created the match is rated, and only when they're its only player.
    const uid = m.createdBy;
    if (humans.length !== 1 || humans[0] !== uid) return null;
    const r = results[uid];
    if (!valid(r) || r.forfeit && r.score === undefined) return null;
    const outcome = r.forfeit ? 0 : r.score > r.opponentScore ? 1 : r.score < r.opponentScore ? 0 : 0.5;
    const mine = await ratingOf(uid);
    // The bot's rating is judged here, not trusted from the app: it stays within 100 of mine.
    const botR = Math.max(mine - 100, Math.min(mine + 100, Number(m.bot.rating) || mine));
    await matchRef.child('rated').set(true);
    await applyRating(uid, m.players[uid].name, game, outcome, botR, K_BOT);
    return null;
  }

  // Two humans: wait until both have reported (or one has forfeited).
  if (humans.length !== 2) return null;
  const [a, b] = humans;
  const ra = results[a], rb = results[b];
  const forfeit = (ra && ra.forfeit) || (rb && rb.forfeit);
  if (!forfeit && (!valid(ra) || !valid(rb))) return null;
  let oa;
  if (forfeit) oa = ra && ra.forfeit ? (rb && rb.forfeit ? 0.5 : 0) : 1;
  else if (TURN_GAMES.has(game)) {
    // Turn games: both devices ran the same moves, so their reports must agree.
    if (ra.score !== rb.opponentScore || rb.score !== ra.opponentScore) { await matchRef.child('disputed').set(true); return null; }
    oa = ra.score > rb.score ? 1 : ra.score < rb.score ? 0 : 0.5;
  } else oa = ra.score > rb.score ? 1 : ra.score < rb.score ? 0 : 0.5;

  const done = await matchRef.child('rated').transaction(cur => (cur ? undefined : true));
  if (!done.committed) return null;
  const [Ra, Rb] = await Promise.all([ratingOf(a), ratingOf(b)]);
  await applyRating(a, m.players[a].name, game, oa, Rb, K_HUMAN);
  await applyRating(b, m.players[b].name, game, 1 - oa, Ra, K_HUMAN);
  return null;
});

async function applyRating(uid, name, game, outcome, opponentRating, k) {
  const season = seasonId();
  await db().ref(`play/ratings/${uid}`).transaction(cur => {
    const c = cur || { rating: START_RATING, games: 0, wins: 0, streak: 0, best: START_RATING, perGame: {} };
    const delta = Math.round(k * (outcome - expected(c.rating, opponentRating)));
    c.rating = Math.max(100, c.rating + delta);
    c.games = (c.games || 0) + 1;
    if (outcome === 1) { c.wins = (c.wins || 0) + 1; c.streak = (c.streak || 0) + 1; } else c.streak = 0;
    c.best = Math.max(c.best || START_RATING, c.rating);
    c.league = leagueOf(c.rating);
    c.perGame = c.perGame || {};
    const g = c.perGame[game] || { games: 0, wins: 0 };
    g.games++; if (outcome === 1) g.wins++;
    c.perGame[game] = g;
    c.updatedAt = Date.now();
    return c;
  });
  // Season points: a win is 3, a draw 1, plus a little for a winning streak.
  const rating = await ratingOf(uid);
  await db().ref(`play/seasons/${season}/${uid}`).transaction(cur => {
    const c = cur || { points: 0, games: 0 };
    c.points += outcome === 1 ? 3 : outcome === 0.5 ? 1 : 0;
    c.games++;
    c.name = name || 'Player';
    c.rating = rating;
    c.league = leagueOf(rating);
    return c;
  });
}

// Pure helpers, exported for tests.
exports._test = { expected, leagueOf, seasonId };
