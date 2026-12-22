// Little sounds made on the spot with Web Audio (no files): tile clicks, chimes, a buzzer, dice.
let ctx = null;
const KEY = 'ggplay_sound';
export const soundOn = () => localStorage.getItem(KEY) !== 'off';
export const setSound = on => localStorage.setItem(KEY, on ? 'on' : 'off');

function ac() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, dur, { type = 'sine', gain = 0.18, delay = 0, slide = 0 } = {}) {
  if (!soundOn()) return;
  const a = ac(), t0 = a.currentTime + delay;
  const o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(a.destination);
  o.start(t0); o.stop(t0 + dur + 0.05);
}

function noise(dur, { gain = 0.25, delay = 0, hp = 1200 } = {}) {
  if (!soundOn()) return;
  const a = ac(), t0 = a.currentTime + delay;
  const buf = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 4);
  const src = a.createBufferSource(); src.buffer = buf;
  const f = a.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp;
  const g = a.createGain(); g.gain.value = gain;
  src.connect(f).connect(g).connect(a.destination);
  src.start(t0);
}

export const sfx = {
  click: () => noise(0.05, { gain: 0.35, hp: 2500 }),
  place: () => { noise(0.06, { gain: 0.4, hp: 900 }); tone(180, 0.06, { type: 'triangle', gain: 0.08 }); },
  good: () => [523.25, 659.25, 783.99].forEach((f, i) => tone(f, 0.25, { delay: i * 0.07, type: 'triangle' })),
  great: () => [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => tone(f, 0.35, { delay: i * 0.06, type: 'triangle', gain: 0.16 })),
  bad: () => tone(220, 0.25, { type: 'sawtooth', gain: 0.08, slide: 0.6 }),
  tick: () => tone(1200, 0.03, { type: 'square', gain: 0.03 }),
  dice: () => { for (let i = 0; i < 6; i++) noise(0.04, { delay: i * 0.07 + Math.random() * 0.03, gain: 0.3, hp: 1500 }); },
  coin: () => { tone(1318.5, 0.08, { type: 'square', gain: 0.05 }); tone(1760, 0.18, { type: 'square', gain: 0.05, delay: 0.07 }); },
  bubble: () => tone(300 + Math.random() * 300, 0.12, { type: 'sine', gain: 0.1, slide: 2.2 }),
  win: () => [392, 523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, 0.5, { delay: i * 0.1, type: 'triangle', gain: 0.15 })),
};

export function buzz(ms = 15) { if (navigator.vibrate && soundOn()) navigator.vibrate(ms); }
