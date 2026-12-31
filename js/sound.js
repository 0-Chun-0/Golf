// Sons fabriqués par le navigateur (aucun fichier audio à charger)
const KEY = 'golf3d_sound';
let ctx = null;
let on = true;
try { on = localStorage.getItem(KEY) !== '0'; } catch (e) {}

export const soundOn = () => on;

export function toggleSound() {
  on = !on;
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch (e) {}
  return on;
}

// À appeler depuis un appui sur l'écran : les téléphones bloquent le son sinon
export function unlockSound() {
  if (!on) return;
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state !== 'running') ctx.resume();
  } catch (e) {}
}

function noise(duration, freq, type, volume, q = 0.8) {
  const len = Math.ceil(ctx.sampleRate * duration);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.2);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const filter = ctx.createBiquadFilter();
  filter.type = type; filter.frequency.value = freq; filter.Q.value = q;
  const gain = ctx.createGain();
  gain.gain.value = volume;
  src.connect(filter).connect(gain).connect(ctx.destination);
  src.start();
}

function tone(freqFrom, freqTo, duration, volume, delay = 0, type = 'sine') {
  const t = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freqFrom, t);
  osc.frequency.exponentialRampToValueAtTime(freqTo, t + duration);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(volume, t + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + duration + 0.02);
}

const SOUNDS = {
  hit: () => { noise(0.07, 2600, 'bandpass', 0.9); tone(900, 240, 0.07, 0.4, 0, 'triangle'); },
  bounce: v => { tone(150, 60, 0.13, 0.5 * v); noise(0.06, 500, 'lowpass', 0.4 * v); },
  bunker: () => noise(0.28, 1500, 'lowpass', 0.55),
  water: () => { noise(0.7, 900, 'bandpass', 0.8); tone(420, 130, 0.35, 0.25, 0.05); },
  tree: () => { noise(0.09, 1100, 'bandpass', 1, 3); tone(320, 170, 0.08, 0.4, 0, 'square'); noise(0.5, 4200, 'highpass', 0.16); },
  success: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, f, 0.32, 0.22, i * 0.11, 'triangle')),
  penalty: () => { tone(300, 230, 0.25, 0.2, 0, 'triangle'); tone(220, 150, 0.4, 0.2, 0.24, 'triangle'); }
};

export function play(name, volume = 1) {
  if (!on || !ctx || ctx.state !== 'running') return;
  try { SOUNDS[name](volume); } catch (e) {}
}
