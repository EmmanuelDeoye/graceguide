// The stage: one full-screen 2D canvas that every game paints on. It handles screen size, pixel
// density, the graphics setting, touch / mouse / keyboard input and the frame loop.
//   Low     1× pixels, no glow, few particles: smooth on older phones and kind to the battery.
//   Medium  up to 1.5× pixels, light effects.
//   High    up to 2× pixels, glow, light shafts and dust in the air.
//   Auto    picks for the device and steps down by itself if frames drop.

export const QUALITY = {
  low: { label: 'Low', dpr: 1, particles: 0.35, glow: false, ambient: false },
  medium: { label: 'Medium', dpr: 1.5, particles: 0.7, glow: false, ambient: true },
  high: { label: 'High', dpr: 2, particles: 1, glow: true, ambient: true },
};
const KEY = 'graceplay.quality';
export const savedQualityChoice = () => localStorage.getItem(KEY) || 'auto';
export function autoQuality() {
  const mem = navigator.deviceMemory || 4, cores = navigator.hardwareConcurrency || 4;
  const save = navigator.connection && navigator.connection.saveData;
  if (mem <= 2 || cores <= 2 || save) return 'low';
  if (mem >= 6 && cores >= 6) return 'high';
  return 'medium';
}
export const resolveQuality = c => (c === 'auto' ? autoQuality() : QUALITY[c] ? c : 'medium');

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.choice = savedQualityChoice();
    this.qualityName = resolveQuality(this.choice);
    this.q = QUALITY[this.qualityName];
    this.scene = null;
    this.backdrop = null;
    this.t = 0;
    this.fpsSamples = [];
    this.resize();
    addEventListener('resize', () => this.resize());
    this.bindInput();
    this.last = performance.now();
    requestAnimationFrame(n => this.loop(n));
  }

  setQuality(choice) {
    this.choice = choice;
    localStorage.setItem(KEY, choice);
    this.qualityName = resolveQuality(choice);
    this.q = QUALITY[this.qualityName];
    this.fpsSamples = [];
    this.resize();
  }

  resize() {
    const dpr = Math.min(devicePixelRatio || 1, this.q.dpr);
    this.W = innerWidth; this.H = innerHeight; this.dpr = dpr;
    this.canvas.width = Math.round(this.W * dpr);
    this.canvas.height = Math.round(this.H * dpr);
    this.canvas.style.width = this.W + 'px';
    this.canvas.style.height = this.H + 'px';
    this.scene && this.scene.resize && this.scene.resize(this.W, this.H);
  }

  /** Show a game (or null to go back to the lobby backdrop). */
  play(scene) {
    if (this.scene && this.scene.dispose) this.scene.dispose();
    this.scene = scene;
    this.canvas.classList.toggle('live', !!scene);
    if (scene && scene.resize) scene.resize(this.W, this.H);
  }

  loop(now) {
    requestAnimationFrame(n => this.loop(n));
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (dt > 0.1) dt = 0.1; // a hidden tab or a hiccup never teleports the game
    this.t += dt;
    this.watchFps(dt);
    const { ctx } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const s = this.scene || this.backdrop;
    if (!s) return;
    s.update && s.update(dt, this.t);
    s.draw(ctx, this.W, this.H, this.t);
  }

  // Auto graphics: if the game runs below ~40 frames a second for a while, step down one level.
  watchFps(dt) {
    if (this.choice !== 'auto' || !this.scene) return;
    this.fpsSamples.push(dt);
    if (this.fpsSamples.length < 120) return;
    const avg = this.fpsSamples.reduce((a, b) => a + b, 0) / this.fpsSamples.length;
    this.fpsSamples = [];
    if (1 / avg < 40 && this.qualityName !== 'low') {
      this.qualityName = this.qualityName === 'high' ? 'medium' : 'low';
      this.q = QUALITY[this.qualityName];
      this.resize();
    }
  }

  bindInput() {
    const c = this.canvas;
    const pos = e => ({ x: e.clientX, y: e.clientY, id: e.pointerId });
    c.addEventListener('pointerdown', e => { c.setPointerCapture(e.pointerId); this.scene?.down?.(pos(e)); e.preventDefault(); });
    c.addEventListener('pointermove', e => { this.scene?.move?.(pos(e)); });
    c.addEventListener('pointerup', e => { this.scene?.up?.(pos(e)); });
    c.addEventListener('pointercancel', e => { this.scene?.up?.(pos(e)); });
    addEventListener('keydown', e => {
      if (!this.scene?.key || e.target.closest?.('input,textarea')) return;
      if (this.scene.key(e.key, e) !== false && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(e.key)) e.preventDefault();
    });
  }
}
