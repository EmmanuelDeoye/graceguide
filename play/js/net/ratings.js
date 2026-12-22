// Ranked: skill rating (Elo), leagues and weekly seasons. Ratings are written only by the server
// (functions/play.js), so nobody can give themselves a better rank; the app just reads them.
import { db, user } from './firebase.js';
import { esc } from '../ui.js';

export const START_RATING = 1000;
export const LEAGUES = [
  { name: 'Bronze', min: 0, m1: '#e2a36c', m2: '#7c4419', icon: '🥉' },
  { name: 'Silver', min: 1100, m1: '#f2f2f2', m2: '#8a8f99', icon: '🥈' },
  { name: 'Gold', min: 1250, m1: '#ffe08a', m2: '#a8741c', icon: '🥇' },
  { name: 'Sapphire', min: 1400, m1: '#9cc4ff', m2: '#1f4f9a', icon: '💎' },
  { name: 'Ruby', min: 1550, m1: '#ff9d9d', m2: '#8f1c1c', icon: '♦️' },
  { name: 'Glory', min: 1700, m1: '#fff6c9', m2: '#c58f12', icon: '👑' },
];
export const leagueOf = r => LEAGUES.slice().reverse().find(l => r >= l.min) || LEAGUES[0];

/** Weekly seasons, Monday to Sunday (UTC): "2026-W52". */
export function seasonId(d = new Date()) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = t.getUTCFullYear();
  const week = Math.ceil(((t - Date.UTC(y, 0, 1)) / 86400000 + 1) / 7);
  return `${y}-W${String(week).padStart(2, '0')}`;
}
export function seasonEndsIn(d = new Date()) {
  const day = d.getUTCDay() || 7;
  const end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + (8 - day));
  const ms = end - d.getTime();
  const days = Math.floor(ms / 86400000), hours = Math.floor((ms % 86400000) / 3600000);
  return days ? `${days}d ${hours}h` : `${hours}h`;
}

/** Elo: the expected score and the change after a game (also used to preview, the server decides). */
export const expected = (a, b) => 1 / (1 + Math.pow(10, (b - a) / 400));
export function eloChange(mine, theirs, result, k = 32) { return Math.round(k * (result - expected(mine, theirs))); }

export async function myRating(uid = user()?.uid) {
  if (!uid) return null;
  try {
    const s = (await db.ref(`play/ratings/${uid}`).once('value')).val();
    const rating = s?.rating ?? START_RATING;
    return { rating, games: s?.games || 0, wins: s?.wins || 0, streak: s?.streak || 0, best: s?.best || rating, league: leagueOf(rating).name, perGame: s?.perGame || {} };
  } catch { return { rating: START_RATING, games: 0, wins: 0, streak: 0, best: START_RATING, league: leagueOf(START_RATING).name, perGame: {} }; }
}

export async function fillRankedCard(el) {
  if (!user()) return;
  const r = await myRating();
  if (!r) return;
  const L = leagueOf(r.rating);
  const medal = el.querySelector('[data-medal]');
  medal.textContent = L.icon; medal.style.setProperty('--m1', L.m1); medal.style.setProperty('--m2', L.m2);
  el.querySelector('[data-league]').textContent = `${L.name} league · ${r.rating}`;
  el.querySelector('[data-rating]').textContent = `Season ${seasonId()} ends in ${seasonEndsIn()} · ${r.wins}/${r.games} wins`;
}

export async function seasonTop(limit = 20) {
  try {
    const snap = await db.ref(`play/seasons/${seasonId()}`).orderByChild('points').limitToLast(limit).once('value');
    const rows = [];
    snap.forEach(c => { rows.push({ uid: c.key, ...c.val() }); });
    return rows.sort((a, b) => b.points - a.points);
  } catch { return []; }
}

export async function statsHtml() {
  const r = await myRating();
  if (!r) return '';
  const L = leagueOf(r.rating);
  const top = await seasonTop(10);
  return `<div class="row"><div class="league-medal" style="--m1:${L.m1};--m2:${L.m2}">${L.icon}</div>
      <div class="grow"><b style="font-size:18px">${L.name} · ${r.rating}</b><div class="muted">Best ${r.best} · ${r.wins} wins in ${r.games} ranked games${r.streak > 1 ? ` · ${r.streak} wins in a row` : ''}</div></div></div>
    <div class="muted" style="margin:10px 0 6px">This week's season (${seasonId()}, ends in ${seasonEndsIn()})</div>
    ${top.length ? top.map((x, i) => `<div class="row" style="margin:4px 0"><b style="width:22px">${i + 1}.</b><span class="grow">${esc(x.name || 'Player')}</span><b>${x.points}</b></div>`).join('') : '<p class="muted">No ranked games yet this week. Be the first!</p>'}`;
}
