// Scripture Tiles — the rules, with no graphics: the board, the bag, checking a play, scoring and the
// computer player. Every client runs the same rules on the same moves, so online games always agree.
import { WORDS } from '../data/words.js';
import { LETTER_POINTS } from '../data/letters.js';
import { seeded, shuffleWith } from '../ui.js';

export const N = 11;
export const CENTER = 5;
export const RACK = 7;
export const FULL_RACK_BONUS = 50;
export const MAX_TURNS_EACH = 12;

// Two-letter words heard all through the KJV (allowed so crossings are possible).
export const TWO = new Set('AN AS AT BE BY DO GO HE IF IN IS IT LO ME MY NO OF OH ON OR SO TO UP US WE YE AM AH'.split(' '));
export const isWord = w => (w.length === 2 ? TWO.has(w) : WORDS.has(w));

// Our own bonus squares. word: multiplies the whole word; letter: multiplies that letter.
//   Ark (centre, word ×2) · Crown (word ×3) · Altar (word ×2) · Lamp (letter ×3) · Oil (letter ×2)
export const BONUS = (() => {
  const b = {};
  const set = (cells, kind) => cells.forEach(([r, c]) => { b[r * N + c] = kind; });
  set([[5, 5]], 'ark');
  set([[0, 5], [5, 0], [10, 5], [5, 10]], 'crown');
  set([[2, 5], [5, 2], [8, 5], [5, 8], [1, 1], [1, 9], [9, 1], [9, 9]], 'altar');
  set([[3, 3], [3, 7], [7, 3], [7, 7], [0, 0], [0, 10], [10, 0], [10, 10]], 'lamp');
  set([[4, 4], [4, 6], [6, 4], [6, 6], [0, 2], [2, 0], [0, 8], [8, 0], [10, 2], [2, 10], [10, 8], [8, 10], [3, 5], [5, 3], [7, 5], [5, 7]], 'oil');
  return b;
})();
export const BONUS_INFO = {
  ark: { label: 'ARK', word: 2, letter: 1, color: '#c9a24a' },
  crown: { label: 'CROWN', word: 3, letter: 1, color: '#b4302c' },
  altar: { label: 'ALTAR', word: 2, letter: 1, color: '#d9794e' },
  lamp: { label: 'LAMP', word: 1, letter: 3, color: '#2a5d9f' },
  oil: { label: 'OIL', word: 1, letter: 2, color: '#6fa5d8' },
};

// The bag: 86 tiles, weighted to the letters Bible words use most.
const BAG = { A: 9, B: 2, C: 2, D: 4, E: 11, F: 2, G: 3, H: 4, I: 7, J: 1, K: 1, L: 4, M: 3, N: 6, O: 7, P: 2, Q: 1, R: 6, S: 5, T: 6, U: 3, V: 1, W: 2, X: 1, Y: 2, Z: 1 };

export class TilesGame {
  constructor(seed, playerIds) {
    this.seed = String(seed);
    this.players = playerIds.slice();
    this.board = new Array(N * N).fill(null);
    const all = [];
    for (const [L, n] of Object.entries(BAG)) for (let i = 0; i < n; i++) all.push(L);
    this.bag = shuffleWith(all, seeded('tiles-bag:' + seed));
    this.racks = {}; this.scores = {}; this.turnsTaken = {};
    for (const p of this.players) { this.racks[p] = this.draw(RACK); this.scores[p] = 0; this.turnsTaken[p] = 0; }
    this.turn = 0; this.passes = 0; this.moveNo = 0; this.over = false; this.history = [];
  }
  get current() { return this.players[this.turn % this.players.length]; }
  get empty() { return this.board.every(x => !x); }
  at(r, c) { return r < 0 || c < 0 || r >= N || c >= N ? null : this.board[r * N + c]; }
  draw(n) { return this.bag.splice(0, Math.min(n, this.bag.length)); }

  /** Check a play (tiles: [{r, c, L}]) without changing anything. → { ok, error, words: [{word, score}], score } */
  check(tiles, rackOf = this.current) {
    if (!tiles.length) return { ok: false, error: 'Place some tiles first' };
    const rack = this.racks[rackOf].slice();
    for (const t of tiles) {
      if (t.r < 0 || t.c < 0 || t.r >= N || t.c >= N) return { ok: false, error: 'Off the board' };
      if (this.at(t.r, t.c)) return { ok: false, error: 'That square is taken' };
      const i = rack.indexOf(t.L);
      if (i === -1) return { ok: false, error: 'Not your tile' };
      rack.splice(i, 1);
    }
    const keys = new Set(tiles.map(t => t.r * N + t.c));
    if (keys.size !== tiles.length) return { ok: false, error: 'Two tiles on one square' };
    const sameRow = tiles.every(t => t.r === tiles[0].r), sameCol = tiles.every(t => t.c === tiles[0].c);
    if (!sameRow && !sameCol) return { ok: false, error: 'Tiles must be in one line' };
    const placed = new Map(tiles.map(t => [t.r * N + t.c, t.L]));
    const get = (r, c) => (r < 0 || c < 0 || r >= N || c >= N ? null : placed.get(r * N + c) || this.board[r * N + c]);
    // No gaps along the line.
    const horiz = tiles.length > 1 ? sameRow : (get(tiles[0].r, tiles[0].c - 1) || get(tiles[0].r, tiles[0].c + 1));
    if (tiles.length > 1) {
      const fixed = horiz ? tiles[0].r : tiles[0].c;
      const span = tiles.map(t => (horiz ? t.c : t.r));
      for (let k = Math.min(...span); k <= Math.max(...span); k++) if (!(horiz ? get(fixed, k) : get(k, fixed))) return { ok: false, error: 'Leave no gaps' };
    }
    // Every word made: along the line and across each new tile.
    const wordAt = (r, c, dr, dc) => {
      while (get(r - dr, c - dc)) { r -= dr; c -= dc; }
      let w = '', score = 0, mult = 1, cells = [], touchesOld = false;
      while (get(r, c)) {
        const L = get(r, c), key = r * N + c, isNew = placed.has(key);
        let pts = LETTER_POINTS[L] || 0;
        if (isNew && BONUS[key]) { const b = BONUS_INFO[BONUS[key]]; pts *= b.letter; mult *= b.word; }
        if (!isNew) touchesOld = true;
        w += L; score += pts; cells.push(key);
        r += dr; c += dc;
      }
      return { word: w, score: score * mult, cells, touchesOld };
    };
    const words = [];
    const main = wordAt(tiles[0].r, tiles[0].c, horiz ? 0 : 1, horiz ? 1 : 0);
    if (main.word.length >= 2) words.push(main);
    for (const t of tiles) {
      const cross = wordAt(t.r, t.c, horiz ? 1 : 0, horiz ? 0 : 1);
      if (cross.word.length >= 2) words.push(cross);
    }
    if (!words.length) return { ok: false, error: 'Make a word of 2 letters or more' };
    if (this.empty) {
      if (!placed.has(CENTER * N + CENTER)) return { ok: false, error: 'The first word must cover the Ark (centre)' };
    } else if (!words.some(w => w.touchesOld)) return { ok: false, error: 'Join your word to the tiles on the board' };
    const bad = words.find(w => !isWord(w.word));
    if (bad) return { ok: false, error: `“${bad.word}” isn't in our Bible word list` };
    let score = words.reduce((a, w) => a + w.score, 0);
    const full = tiles.length === RACK;
    if (full) score += FULL_RACK_BONUS;
    return { ok: true, words: words.map(w => ({ word: w.word, score: w.score })), score, full };
  }

  /** Apply a move: { type: 'play', tiles } | { type: 'swap', letters } | { type: 'pass' }. Returns the result. */
  apply(move, by = this.current) {
    if (this.over) return { ok: false, error: 'The game is over' };
    if (by !== this.current) return { ok: false, error: 'Not your turn' };
    let res = { ok: true, score: 0 };
    if (move.type === 'play') {
      res = this.check(move.tiles, by);
      if (!res.ok) return res;
      for (const t of move.tiles) { this.board[t.r * N + t.c] = t.L; this.racks[by].splice(this.racks[by].indexOf(t.L), 1); }
      this.racks[by].push(...this.draw(move.tiles.length));
      this.scores[by] += res.score;
      this.passes = 0;
    } else if (move.type === 'swap') {
      if (this.bag.length < RACK) return { ok: false, error: 'Too few tiles left to swap' };
      const rack = this.racks[by];
      for (const L of move.letters) { const i = rack.indexOf(L); if (i === -1) return { ok: false, error: 'Not your tile' }; rack.splice(i, 1); }
      rack.push(...this.draw(move.letters.length));
      this.bag = shuffleWith(this.bag.concat(move.letters), seeded(`tiles-swap:${this.seed}:${this.moveNo}`));
      this.passes++;
    } else {
      this.passes++;
    }
    this.history.push({ by, move, score: res.score || 0, words: res.words || [] });
    this.turnsTaken[by]++;
    this.moveNo++;
    this.turn++;
    // The game ends when someone has played out after the bag is empty, after 4 passes in a row,
    // or when everyone has had their turns.
    const outOfTiles = this.bag.length === 0 && this.racks[by].length === 0;
    const allDone = this.players.every(p => this.turnsTaken[p] >= MAX_TURNS_EACH);
    if (outOfTiles || this.passes >= 2 * this.players.length || allDone) this.finish(outOfTiles ? by : null);
    return res;
  }

  finish(wentOut) {
    this.over = true;
    let bonus = 0;
    for (const p of this.players) {
      const left = this.racks[p].reduce((a, L) => a + (LETTER_POINTS[L] || 0), 0);
      this.scores[p] -= left; bonus += left;
    }
    if (wentOut) this.scores[wentOut] += bonus;
  }
  winner() {
    const best = Math.max(...this.players.map(p => this.scores[p]));
    const top = this.players.filter(p => this.scores[p] === best);
    return top.length === 1 ? top[0] : null;
  }

  /** Every legal play for a rack (the computer player's search). Best first. */
  allPlays(player = this.current, limit = 400) {
    const rack = this.racks[player];
    const have = {};
    rack.forEach(L => { have[L] = (have[L] || 0) + 1; });
    const boardLetters = {};
    this.board.forEach(L => { if (L) boardLetters[L] = (boardLetters[L] || 0) + 1; });
    const plays = [];
    const seen = new Set();
    const candidates = [...WORDS, ...TWO].filter(w => {
      if (w.length > N) return false;
      const need = {};
      for (const L of w) need[L] = (need[L] || 0) + 1;
      for (const L in need) if ((have[L] || 0) + (boardLetters[L] || 0) < need[L]) return false;
      return true;
    });
    const empty = this.empty;
    for (const w of candidates) {
      for (const horiz of [true, false]) {
        const maxR = horiz ? N - 1 : N - w.length, maxC = horiz ? N - w.length : N - 1;
        for (let r = 0; r <= maxR; r++) for (let c = 0; c <= maxC; c++) {
          if (empty && !(horiz ? r === CENTER && c <= CENTER && c + w.length > CENTER : c === CENTER && r <= CENTER && r + w.length > CENTER)) continue;
          // The word must not run on into other tiles.
          if (horiz ? (this.at(r, c - 1) || this.at(r, c + w.length)) : (this.at(r - 1, c) || this.at(r + w.length, c))) continue;
          const pool = { ...have };
          const tiles = [];
          let ok = true, usesBoard = false, adjacent = false;
          for (let k = 0; k < w.length; k++) {
            const rr = horiz ? r : r + k, cc = horiz ? c + k : c;
            const on = this.at(rr, cc);
            if (on) { if (on !== w[k]) { ok = false; break; } usesBoard = true; continue; }
            if (!pool[w[k]]) { ok = false; break; }
            pool[w[k]]--;
            tiles.push({ r: rr, c: cc, L: w[k] });
            if (this.at(rr - 1, cc) || this.at(rr + 1, cc) || this.at(rr, cc - 1) || this.at(rr, cc + 1)) adjacent = true;
          }
          if (!ok || !tiles.length || (!empty && !usesBoard && !adjacent)) continue;
          const key = tiles.map(t => `${t.r},${t.c},${t.L}`).join('|');
          if (seen.has(key)) continue;
          seen.add(key);
          const res = this.check(tiles, player);
          if (res.ok) plays.push({ tiles, score: res.score, words: res.words });
        }
      }
    }
    plays.sort((a, b) => b.score - a.score);
    return plays.slice(0, limit);
  }

  /** The computer's move. level: 'easy' | 'medium' | 'hard' (or a rating number). */
  botMove(player = this.current, level = 'medium', rnd = Math.random) {
    const plays = this.allPlays(player);
    if (!plays.length) {
      if (this.bag.length >= RACK) {
        const rack = this.racks[player];
        const worst = rack.filter(L => 'QZXJKVW'.includes(L) || rack.filter(x => x === L).length > 2);
        return { type: 'swap', letters: worst.length ? worst.slice(0, 4) : rack.slice(0, 3) };
      }
      return { type: 'pass' };
    }
    const pick = level === 'hard' ? 0.05 : level === 'easy' ? 0.55 : 0.25;
    const i = Math.min(plays.length - 1, Math.floor(rnd() * pick * plays.length));
    return { type: 'play', tiles: plays[i].tiles };
  }
}
