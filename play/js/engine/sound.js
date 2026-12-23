// Sound made on the fly with Web Audio (no files to download): taps, stone hits, splashes, bells,
// ram's horns and drums. Also a short vibration on phones that have it.
const KEY = 'graceplay.sound';
let on = localStorage.getItem(KEY) !== 'off';
let ac = null, master = null, noiseBuf = null;

export const soundOn = () => on;
export function setSound(v) { on = v; localStorage.setItem(KEY, v ? 'on' : 'off'); }

export function audio() {
  if (!ac) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ac = new AC();
    master = ac.createGain(); master.gain.value = 0.55; master.connect(ac.destination);
    noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ac.state === 'suspended') ac.resume();
  return ac;
}
export const audioNow = () => (ac ? ac.currentTime : performance.now() / 1000);

function tone(freq, dur, { type = 'sine', vol = 0.3, at = 0, slide = 0, attack = 0.005 } = {}) {
  if (!on || !audio()) return;
  const t = (at || ac.currentTime);
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
}
function noise(dur, { vol = 0.3, at = 0, freq = 1200, q = 0.8, type = 'bandpass', slide = 1 } = {}) {
  if (!on || !audio()) return;
  const t = at || ac.currentTime;
  const s = ac.createBufferSource(); s.buffer = noiseBuf;
  const f = ac.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (slide !== 1) f.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
  const g = ac.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(master); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
}

export function buzz(ms = 20) { if (on && navigator.vibrate) try { navigator.vibrate(ms); } catch { /* not allowed */ } }

export const sfx = {
  click: () => tone(660, 0.06, { type: 'triangle', vol: 0.15 }),
  tick: () => tone(1200, 0.04, { type: 'square', vol: 0.05 }),
  good: () => { tone(660, 0.12, { type: 'triangle', vol: 0.2 }); tone(990, 0.16, { type: 'triangle', vol: 0.15, at: audioNow() + 0.07 }); },
  great: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, { type: 'triangle', vol: 0.16, at: audioNow() + i * 0.07 })),
  bad: () => { tone(220, 0.25, { type: 'sawtooth', vol: 0.12, slide: 0.6 }); buzz(60); },
  win: () => [392, 523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.35, { type: 'triangle', vol: 0.15, at: audioNow() + i * 0.09 })),
  whoosh: () => noise(0.25, { vol: 0.25, freq: 600, slide: 3 }),
  thud: () => { tone(110, 0.18, { type: 'sine', vol: 0.4, slide: 0.5 }); noise(0.1, { vol: 0.2, freq: 400 }); buzz(25); },
  crack: () => { noise(0.22, { vol: 0.35, freq: 1800, q: 0.5 }); tone(160, 0.12, { type: 'square', vol: 0.08, slide: 0.5 }); },
  crumble: () => { for (let i = 0; i < 5; i++) noise(0.3, { vol: 0.25, freq: 300 + Math.random() * 500, at: audioNow() + i * 0.06 }); buzz(80); },
  splash: () => noise(0.5, { vol: 0.3, freq: 900, q: 0.4, slide: 0.4 }),
  coin: () => { tone(1320, 0.08, { type: 'square', vol: 0.06 }); tone(1760, 0.14, { type: 'square', vol: 0.06, at: audioNow() + 0.06 }); },
  bell: (f = 880, at) => { tone(f, 0.9, { type: 'sine', vol: 0.22, at }); tone(f * 2.76, 0.5, { type: 'sine', vol: 0.05, at }); },
  fire: () => noise(0.5, { vol: 0.25, freq: 500, q: 0.3, type: 'lowpass', slide: 2 }),
  shatter: () => { noise(0.18, { vol: 0.35, freq: 3000, q: 1.5 }); tone(1800, 0.1, { type: 'triangle', vol: 0.06, slide: 0.4 }); },
  // A ram's horn (shofar): rough, rising and bright.
  horn: (f = 233, at, dur = 0.35) => {
    if (!on || !audio()) return;
    const t = at || ac.currentTime;
    [1, 2, 3].forEach((h, i) => tone(f * h, dur, { type: i ? 'sawtooth' : 'triangle', vol: [0.16, 0.05, 0.03][i], at: t, attack: 0.03, slide: 1.04 }));
  },
  drum: (at, deep = true) => { tone(deep ? 70 : 140, 0.25, { type: 'sine', vol: deep ? 0.5 : 0.25, at, slide: 0.5 }); noise(0.08, { vol: 0.12, freq: deep ? 200 : 2500, at }); },
};
