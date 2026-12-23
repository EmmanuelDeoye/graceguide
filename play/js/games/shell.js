// The frame every game runs in: how-to scroll, score and timer, lives, pause, the end scroll with
// the verse you played for, best scores, the daily challenge, and ranked matches.
//
// A game is a plain object:
//   { id, title, howTo, duration (seconds, 0 = until you fail), lives (0 = none),
//     init(g), update(g, dt), draw(g, ctx), down/move/up(g, point), key(g, key), resize(g) }
// and it talks to the frame through g: g.add(points, x, y), g.hit() (lose a life), g.over(), g.fx, g.rnd …
import { FX } from '../engine/fx.js';
import { sfx, buzz } from '../engine/sound.js';
import { h, esc, seeded, todayKey, fmtTime } from '../ui.js';

const bestKey = id => `graceplay.best.${id}`;
export const bestOf = id => Number(localStorage.getItem(bestKey(id)) || 0);
const dailyKey = id => `graceplay.daily.${id}.${todayKey()}`;
export const dailyDone = id => localStorage.getItem(dailyKey(id));

export function runGame(def, ctx) {
  const { stage, ui, mode, match } = ctx;
  const seed = match ? match.seed : mode === 'daily' ? `${def.id}-${todayKey()}` : ctx.seed || `${def.id}-${Date.now()}-${Math.random()}`;
  const fx = new FX(stage);
  const g = {
    def, stage, fx, sfx, buzz, mode, match, seed,
    rnd: seeded(seed),
    W: stage.W, H: stage.H, t: 0,
    score: 0, lives: def.lives || 0,
    running: false, ended: false, paused: false,
    timeLeft: def.duration || 0,
    get q() { return stage.q; },
    add(pts, x, y, color) {
      if (g.ended) return;
      g.score = Math.max(0, g.score + pts);
      if (x != null && pts) fx.text((pts > 0 ? '+' : '') + pts, x, y, { color: color || (pts > 0 ? '#ffe39a' : '#ff9a8a') });
      renderHud(true);
      match && match.report(g.score);
    },
    hit(x, y) {
      if (g.ended || !def.lives) return;
      g.lives--; sfx.bad(); fx.shake(12, 0.3);
      renderHud();
      if (g.lives <= 0) g.over('lives');
    },
    info(html) { infoEl.innerHTML = html; },
    over(reason = 'done') {
      if (g.ended) return;
      g.ended = true; g.running = false; g.endReason = reason;
      setTimeout(finish, def.endDelay ?? 900);
    },
  };

  // ---------- HUD ----------
  const hud = h(`<div class="screen game-screen ${match ? 'versus-on' : ''}">
    <div class="hud">
      <button class="mbtn round" data-a="exit" aria-label="Leave">✕</button>
      <div class="hud-score"><small>SCORE</small><b data-score>0</b></div>
      <div class="versus hidden" data-versus></div>
      <div class="hud-right"><div class="hud-lives" data-lives></div><div class="hud-time" data-time></div></div>
    </div>
    <div class="hud-info" data-info></div>
  </div>`);
  const scoreEl = hud.querySelector('[data-score]'), timeEl = hud.querySelector('[data-time]'), livesEl = hud.querySelector('[data-lives]'), infoEl = hud.querySelector('[data-info]');
  ui.mount(hud);
  if (match) match.attachVersus(hud.querySelector('[data-versus]'));
  hud.querySelector('[data-a="exit"]').onclick = () => { sfx.click(); confirmLeave(); };

  let lastShown = -1;
  function renderHud(bump) {
    scoreEl.textContent = g.score;
    if (bump) { scoreEl.classList.remove('bump'); void scoreEl.offsetWidth; scoreEl.classList.add('bump'); }
    livesEl.innerHTML = def.lives ? Array.from({ length: def.lives }, (_, i) => `<i class="${i < g.lives ? 'on' : ''}"></i>`).join('') : '';
    if (def.duration) {
      const s = Math.ceil(g.timeLeft);
      if (s !== lastShown) { lastShown = s; timeEl.textContent = fmtTime(s * 1000); timeEl.classList.toggle('low', s <= 10); if (s <= 5 && s > 0 && g.running) sfx.tick(); }
    } else timeEl.textContent = '';
  }

  function confirmLeave() {
    if (g.ended) return ctx.onExit();
    const wasPaused = g.paused; g.paused = true;
    const s = ui.sheet(`<h2 class="title">${match ? 'Leave the match?' : 'Paused'}</h2>
      <p class="muted">${match ? 'Leaving now counts as a loss.' : esc(def.title)}</p>
      <div class="row"><button class="mbtn grow" data-a="stay">${match ? 'Keep playing' : 'Resume'}</button><button class="mbtn ruby grow" data-a="leave">Leave</button></div>`, { center: true, onClose: () => { g.paused = wasPaused && false; } });
    s.el.addEventListener('click', e => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === 'stay') s.close();
      if (a === 'leave') { s.close(); ctx.onExit(); }
    });
  }

  // ---------- the scene the stage draws ----------
  const scene = {
    resize(W, H) { g.W = W; g.H = H; def.resize && def.resize(g); },
    update(dt) {
      if (g.paused) return;
      fx.update(dt);
      if (!g.running && !g.ended) { def.idle && def.idle(g, dt); return; }
      g.t += dt;
      if (g.running && def.duration) {
        g.timeLeft = Math.max(0, def.duration - g.t);
        renderHud();
        if (g.timeLeft <= 0) { g.over('time'); }
      }
      def.update(g, dt);
    },
    draw(c) {
      c.save();
      fx.applyShake(c);
      def.draw(g, c);
      fx.draw(c);
      c.restore();
    },
    down(p) { if (g.running && !g.paused) def.down && def.down(g, p); },
    move(p) { if (g.running && !g.paused) def.move && def.move(g, p); },
    up(p) { if (g.running && !g.paused) def.up && def.up(g, p); },
    key(k, e) { if (k === 'Escape') { confirmLeave(); return; } if (g.running && !g.paused && def.key) return def.key(g, k, e); return false; },
    dispose() { document.removeEventListener('visibilitychange', onHide); def.dispose && def.dispose(g); },
  };
  def.init(g);
  stage.play(scene);
  renderHud();

  const onHide = () => { if (document.hidden && g.running && !match) confirmLeave(); };
  document.addEventListener('visibilitychange', onHide);

  function begin() { g.running = true; def.start && def.start(g); }
  if (match) begin(); // the match's countdown has already run
  else intro();

  function intro() {
    const best = bestOf(def.id);
    const s = ui.sheet(`<div class="scroll-card">
      <div class="scroll-roll top"></div>
      <div class="scroll-body">
        <div class="dropcap-title"><span class="dropcap">${esc(def.title[0])}</span>${esc(def.title.slice(1))}</div>
        ${mode === 'daily' ? '<div class="ribbon">Daily challenge · same game for everyone today</div>' : ''}
        <ul class="howto">${def.howTo.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
        ${best ? `<p class="muted center">Your best: <b>${best}</b></p>` : ''}
        <button class="mbtn gold block" data-a="go">Begin</button>
      </div>
      <div class="scroll-roll bottom"></div></div>`, { center: true, bare: true, onClose: () => { if (!g.running && !g.ended) ctx.onExit(); } });
    s.el.querySelector('[data-a="go"]').onclick = () => { sfx.great(); s.close(true); begin(); };
  }

  function finish() {
    if (match) { match.finish({ score: g.score }); return; }
    const prevBest = bestOf(def.id);
    const isBest = g.score > prevBest;
    if (isBest) localStorage.setItem(bestKey(def.id), String(g.score));
    if (mode === 'daily') localStorage.setItem(dailyKey(def.id), String(g.score));
    isBest && g.score > 0 ? sfx.win() : sfx.good();
    const verse = g.verse || def.verse;
    const s = ui.sheet(`<div class="scroll-card">
      <div class="scroll-roll top"></div>
      <div class="scroll-body center">
        <div class="end-reason">${esc(def.endText ? def.endText(g) : g.endReason === 'time' ? 'Time!' : 'Well played')}</div>
        <div class="big-score">${g.score}</div>
        <p class="muted">${isBest && g.score > 0 ? '<b class="newbest">A new best!</b>' : `Best ${Math.max(prevBest, g.score)}`}${mode === 'daily' ? ' · Daily challenge' : ''}</p>
        ${verse ? `<blockquote class="verse"><span>${esc(verse[1])}</span><cite>${esc(verse[0])} (KJV)</cite></blockquote>` : ''}
        <div class="row"><button class="mbtn grow" data-a="lobby">Games</button><button class="mbtn gold grow" data-a="again">${mode === 'daily' ? 'Practice' : 'Play again'}</button></div>
      </div>
      <div class="scroll-roll bottom"></div></div>`, { center: true, bare: true });
    s.el.addEventListener('click', e => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (!a) return;
      s.close();
      a === 'again' ? ctx.restart('practice') : ctx.onExit();
    });
  }

  return { cleanup() { stage.play(null); g.ended = true; } };
}

/** Pick a verse for this game from its seed (so both players in a match see the same one). */
export function pickVerse(g, list) { return list[Math.floor(g.rnd() * list.length)]; }
