// Promised Land — the rules, with no graphics. A round journey of 24 places through four regions of the
// Bible lands. Roll, travel, claim cities with talents, build a Well and then a Tower, and collect tolls.
// Land on someone else's city and you may answer a Bible question: right, and the toll is halved.
// Every client runs these rules on the same moves (dice come from the game seed), so online games agree.
import { seeded } from '../ui.js';

export const START_TALENTS = 1200;
export const PASS_BONUS = 200;
export const MAX_ROUNDS = 18;

export const REGIONS = {
  galilee: { name: 'Galilee', color: '#3f9b5f' },
  samaria: { name: 'Samaria', color: '#3d7bc8' },
  judea:   { name: 'Judea',   color: '#d7a63a' },
  negev:   { name: 'Negev',   color: '#c2523f' },
};

// The journey (index 0 is Jerusalem, where everyone starts). Prices rise as the road goes on.
export const SPACES = [
  { kind: 'start', name: 'Jerusalem' },
  { kind: 'city', name: 'Nazareth', region: 'galilee', price: 120 },
  { kind: 'city', name: 'Cana', region: 'galilee', price: 130 },
  { kind: 'manna', name: 'Manna' },
  { kind: 'city', name: 'Capernaum', region: 'galilee', price: 150 },
  { kind: 'city', name: 'Bethsaida', region: 'galilee', price: 160 },
  { kind: 'well', name: "Jacob's Well" },
  { kind: 'city', name: 'Shechem', region: 'samaria', price: 200 },
  { kind: 'city', name: 'Samaria', region: 'samaria', price: 210 },
  { kind: 'scroll', name: 'Scroll' },
  { kind: 'city', name: 'Shiloh', region: 'samaria', price: 230 },
  { kind: 'city', name: 'Bethel', region: 'samaria', price: 240 },
  { kind: 'wilderness', name: 'Wilderness' },
  { kind: 'city', name: 'Bethlehem', region: 'judea', price: 280 },
  { kind: 'city', name: 'Hebron', region: 'judea', price: 290 },
  { kind: 'manna', name: 'Manna' },
  { kind: 'city', name: 'Jericho', region: 'judea', price: 310 },
  { kind: 'city', name: 'Bethany', region: 'judea', price: 320 },
  { kind: 'scroll', name: 'Scroll' },
  { kind: 'city', name: 'Beersheba', region: 'negev', price: 360 },
  { kind: 'city', name: 'Gerar', region: 'negev', price: 370 },
  { kind: 'tithe', name: 'Tithe' },
  { kind: 'city', name: 'Kadesh', region: 'negev', price: 390 },
  { kind: 'city', name: 'Zoar', region: 'negev', price: 400 },
];
export const RING = SPACES.length;

export const toll = (space, level, fullRegion) => Math.round(space.price * (0.2 + level * 0.5) * (fullRegion ? 2 : 1));
export const buildCost = space => Math.round(space.price * 0.6);

export class LandGame {
  constructor(seed, playerIds) {
    this.seed = String(seed);
    this.players = playerIds.slice();
    this.pos = {}; this.cash = {}; this.out = {}; this.skip = {};
    for (const p of this.players) { this.pos[p] = 0; this.cash[p] = START_TALENTS; this.out[p] = false; this.skip[p] = false; }
    this.owner = {}; this.level = {}; // space index → player / 0..2 (0 claimed, 1 Well, 2 Tower)
    this.turn = 0; this.round = 1; this.moveNo = 0; this.over = false;
    this.phase = 'roll'; // roll → (decide) → end
    this.pending = null; // what the current player must decide after moving
    this.log = [];
  }
  get current() { return this.players[this.turn % this.players.length]; }
  rng(tag) { return seeded(`land:${this.seed}:${this.moveNo}:${tag}`); }
  regionFull(region, p) { return SPACES.every((s, i) => s.region !== region || this.owner[i] === p); }
  regionCount(region, p) { return SPACES.filter((s, i) => s.region === region && this.owner[i] === p).length; }
  worth(p) {
    let w = this.cash[p];
    for (const [i, o] of Object.entries(this.owner)) if (o === p) w += SPACES[i].price + this.level[i] * buildCost(SPACES[i]);
    return w;
  }

  /** Roll and travel. Returns { dice, from, to, passed, landed: {...} }. */
  roll(p = this.current) {
    if (this.over || p !== this.current || this.phase !== 'roll') return { ok: false, error: 'Not now' };
    if (this.skip[p]) { this.skip[p] = false; this.log.push(`${p} rests in the wilderness`); return this.endTurn({ ok: true, rested: true }); }
    const r = this.rng('dice');
    const dice = [1 + Math.floor(r() * 6), 1 + Math.floor(r() * 6)];
    const from = this.pos[p], steps = dice[0] + dice[1];
    const to = (from + steps) % RING;
    const passed = from + steps >= RING;
    if (passed) this.cash[p] += PASS_BONUS;
    this.pos[p] = to;
    const res = { ok: true, dice, from, to, passed, landed: this.land(p, to) };
    return res;
  }

  land(p, i) {
    const s = SPACES[i];
    if (s.kind === 'city') {
      const o = this.owner[i];
      if (o === undefined) { this.phase = 'decide'; this.pending = { type: 'claim', space: i, price: s.price }; return { type: 'claim', space: i }; }
      if (o === p) {
        const canBuild = this.level[i] < 2 && this.regionCount(s.region, p) >= 2; // two cities in a region let you build
        if (canBuild) { this.phase = 'decide'; this.pending = { type: 'build', space: i, cost: buildCost(s) }; return { type: 'build', space: i }; }
        this.phase = 'end'; return { type: 'home', space: i };
      }
      const due = toll(s, this.level[i], this.regionFull(s.region, o));
      this.phase = 'decide'; this.pending = { type: 'toll', space: i, owner: o, due };
      return { type: 'toll', space: i, owner: o, due };
    }
    this.phase = 'end';
    if (s.kind === 'manna') { const amt = 50 + Math.floor(this.rng('manna')() * 6) * 25; this.cash[p] += amt; return { type: 'manna', amount: amt }; }
    if (s.kind === 'tithe') { const amt = Math.round(this.cash[p] * 0.1); this.cash[p] -= amt; return { type: 'tithe', amount: amt }; }
    if (s.kind === 'wilderness') { this.skip[p] = true; return { type: 'wilderness' }; }
    if (s.kind === 'well') { this.cash[p] += 100; return { type: 'well', amount: 100 }; }
    if (s.kind === 'scroll') { this.phase = 'decide'; this.pending = { type: 'scroll' }; return { type: 'scroll' }; }
    return { type: 'start' };
  }

  /** The current player's decision. d: { claim: bool } | { build: bool } | { answeredRight: bool } (toll and scroll). */
  decide(d, p = this.current) {
    if (this.over || p !== this.current || this.phase !== 'decide' || !this.pending) return { ok: false, error: 'Not now' };
    const pd = this.pending;
    let out = { ok: true, type: pd.type };
    if (pd.type === 'claim' && d.claim && this.cash[p] >= pd.price) { this.cash[p] -= pd.price; this.owner[pd.space] = p; this.level[pd.space] = 0; out.claimed = true; }
    if (pd.type === 'build' && d.build && this.cash[p] >= pd.cost) { this.cash[p] -= pd.cost; this.level[pd.space]++; out.built = this.level[pd.space]; }
    if (pd.type === 'toll') {
      const due = d.answeredRight ? Math.round(pd.due / 2) : pd.due;
      const paid = Math.min(due, this.cash[p]);
      this.cash[p] -= paid; this.cash[pd.owner] += paid;
      out.paid = paid; out.halved = !!d.answeredRight;
      if (this.cash[p] <= 0 && paid < due) this.bankrupt(p, pd.owner);
    }
    if (pd.type === 'scroll') { const amt = d.answeredRight ? 150 : 0; this.cash[p] += amt; out.amount = amt; }
    this.pending = null;
    this.phase = 'end';
    return out;
  }

  bankrupt(p, to) {
    this.out[p] = true;
    for (const [i, o] of Object.entries(this.owner)) if (o === p) { delete this.owner[i]; delete this.level[i]; }
    this.log.push(`${p} is out`);
  }

  /** Finish the current player's turn (after rolling and deciding). */
  endTurn(extra = {}) {
    if (this.phase === 'decide') return { ok: false, error: 'Decide first' };
    this.moveNo++;
    const alive = this.players.filter(x => !this.out[x]);
    do {
      this.turn++;
      if (this.turn % this.players.length === 0) this.round++;
    } while (this.out[this.current] && alive.length > 1);
    this.phase = 'roll';
    if (alive.length <= 1 || this.round > MAX_ROUNDS) this.over = true;
    return { ok: true, ...extra };
  }

  winner() {
    const alive = this.players.filter(p => !this.out[p]);
    return alive.sort((a, b) => this.worth(b) - this.worth(a))[0];
  }

  /** Apply a whole move (online and replays): { roll: true } then { decide } then { end: true }. */
  apply(move, by = this.current) {
    if (move.roll) return this.roll(by);
    if (move.decide) return this.decide(move.decide, by);
    if (move.end) return by === this.current ? this.endTurn() : { ok: false };
    return { ok: false };
  }

  /** What the computer does with a pending decision. */
  botDecide(p = this.current, level = 'medium') {
    const pd = this.pending;
    if (!pd) return {};
    const keep = level === 'hard' ? 250 : level === 'easy' ? 50 : 150; // talents held back for tolls
    if (pd.type === 'claim') return { claim: this.cash[p] - pd.price >= keep };
    if (pd.type === 'build') return { build: this.cash[p] - pd.cost >= keep };
    const odds = level === 'hard' ? 0.8 : level === 'easy' ? 0.45 : 0.65;
    return { answeredRight: this.rng('bot-answer')() < odds };
  }
}
