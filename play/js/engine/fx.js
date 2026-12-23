// Particles, floating words and screen shake, shared by every game.
export class FX {
  constructor(stage) { this.stage = stage; this.parts = []; this.texts = []; this.shakeT = 0; this.shakeA = 0; }
  get mult() { return this.stage.q.particles; }

  /** Burst of particles. shape: 'dot' | 'shard' | 'spark' | 'drop' */
  burst(x, y, { n = 14, color = '#ffd77a', colors, speed = 220, life = 0.8, grav = 500, size = 4, shape = 'dot', spread = Math.PI * 2, angle = -Math.PI / 2 } = {}) {
    const count = Math.max(2, Math.round(n * this.mult));
    for (let i = 0; i < count; i++) {
      const a = angle + (Math.random() - 0.5) * spread;
      const s = speed * (0.4 + Math.random() * 0.8);
      this.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: life * (0.6 + Math.random() * 0.6), max: life, grav, size: size * (0.6 + Math.random() * 0.8), color: colors ? colors[i % colors.length] : color, shape, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 12 });
    }
  }
  text(str, x, y, { color = '#ffe39a', size = 26, life = 1 } = {}) { this.texts.push({ str, x, y, color, size, life, max: life }); }
  shake(amount = 8, time = 0.25) { this.shakeA = Math.max(this.shakeA, amount); this.shakeT = Math.max(this.shakeT, time); }

  update(dt) {
    for (const p of this.parts) { p.life -= dt; p.vy += p.grav * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; }
    this.parts = this.parts.filter(p => p.life > 0);
    for (const t of this.texts) { t.life -= dt; t.y -= 40 * dt; }
    this.texts = this.texts.filter(t => t.life > 0);
    this.shakeT = Math.max(0, this.shakeT - dt);
  }
  /** Apply the screen shake (call between save/restore before drawing the world). */
  applyShake(ctx) {
    if (this.shakeT <= 0) return;
    const a = this.shakeA * (this.shakeT / 0.25);
    ctx.translate((Math.random() - 0.5) * a, (Math.random() - 0.5) * a);
  }
  draw(ctx) {
    for (const p of this.parts) {
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life / p.max * 1.4));
      ctx.fillStyle = p.color;
      if (p.shape === 'shard') { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillRect(-p.size, -p.size * 0.5, p.size * 2, p.size); ctx.restore(); }
      else if (p.shape === 'spark') { ctx.strokeStyle = p.color; ctx.lineWidth = p.size * 0.5; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04); ctx.stroke(); }
      else { ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.globalAlpha = 1;
    for (const t of this.texts) {
      const k = t.life / t.max;
      ctx.globalAlpha = Math.min(1, k * 2);
      ctx.font = `900 ${t.size * (1 + (1 - k) * 0.15)}px "Cinzel", serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(30,16,4,0.8)'; ctx.fillText(t.str, t.x + 1.5, t.y + 2.5);
      ctx.fillStyle = t.color; ctx.fillText(t.str, t.x, t.y);
    }
    ctx.globalAlpha = 1;
  }
}
