// Small UI helpers: build HTML, toasts, sheets, floating points.
export const $ = (sel, root = document) => root.querySelector(sel);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function h(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

export function toast(text, ms = 1800) {
  let wrap = $('.toast-wrap');
  if (!wrap) { wrap = h('<div class="toast-wrap"></div>'); document.body.appendChild(wrap); }
  const el = h(`<div class="toast">${esc(text)}</div>`);
  wrap.appendChild(el);
  setTimeout(() => el.remove(), ms);
}

/** A bottom sheet (or centred card with center: true). Returns { el, close }. */
export function sheet(innerHtml, { center = false, bare = false, onClose, sticky = false } = {}) {
  const ov = h(`<div class="overlay ${center ? 'center' : ''}"><div class="${bare ? 'sheet bare' : 'sheet panel'}">${innerHtml}</div></div>`);
  let closed = false;
  // close(true) closes without running onClose (used when the sheet's own button already acted).
  const close = silent => { if (closed) return; closed = true; ov.remove(); if (!silent && onClose) onClose(); };
  if (!sticky) ov.addEventListener('pointerdown', e => { if (e.target === ov) close(); });
  document.body.appendChild(ov);
  return { el: ov.firstElementChild, close };
}

export function floatScore(text, x, y, color = '#ffe39a') {
  const el = h(`<div class="float-score" style="left:${x}px;top:${y}px;color:${color};text-shadow:0 3px 0 rgba(0,0,0,0.5)">${esc(text)}</div>`);
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1000);
}

export function fmtTime(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Deterministic random numbers from a seed (so both players get the same game). */
export function seeded(seed) {
  let s = 0;
  for (const c of String(seed)) s = (s * 31 + c.charCodeAt(0)) >>> 0;
  s = s || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
export function shuffleWith(arr, rnd) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
export const todayKey = () => new Date().toISOString().slice(0, 10);
