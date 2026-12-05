// Synthesized game sounds (no audio files): horns, the cart's chirp, tyre screech and the hit thud.
// Browsers only allow audio after a user gesture, so the context starts on the first click or key.
let ac = null, noise = null;
function init() {
  if (!ac && window.AudioContext) {
    ac = new AudioContext();
    const len = ac.sampleRate, buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    noise = buf;
  }
  if (ac && ac.state === 'suspended') ac.resume();
}
window.addEventListener('pointerdown', init);
window.addEventListener('keydown', init);

export let muted = false;
export const setMuted = (m) => { muted = m; };
const ready = () => ac && ac.state === 'running' && !muted;

function env(g, t, a, peak, hold, rel) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.setValueAtTime(peak, t + a + hold);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + hold + rel);
}

// a car horn: two detuned reedy tones. pitch ~1 for cars; vol 0..1
export function honk(vol, pitch = 1, dur = 0.38) {
  if (!ready() || vol < 0.01) return;
  const t = ac.currentTime, g = ac.createGain(), f = ac.createBiquadFilter();
  f.type = 'lowpass'; f.frequency.value = 2200;
  for (const hz of [370, 466]) {
    const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz * pitch;
    o.connect(f); o.start(t); o.stop(t + dur + 0.1);
  }
  f.connect(g).connect(ac.destination);
  env(g, t, 0.015, 0.16 * vol, dur, 0.06);
}

// the cart's polite double chirp
export function chirp(vol) {
  if (!ready() || vol < 0.01) return;
  const t = ac.currentTime;
  for (const dt of [0, 0.16]) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sine'; o.frequency.value = 1750;
    o.connect(g).connect(ac.destination); o.start(t + dt); o.stop(t + dt + 0.12);
    env(g, t + dt, 0.005, 0.09 * vol, 0.07, 0.03);
  }
}

// tyre squeal: band-passed noise with a wobbling centre
export function screech(vol, dur = 0.7) {
  if (!ready() || vol < 0.01) return;
  const t = ac.currentTime, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = noise; f.type = 'bandpass'; f.Q.value = 18;
  f.frequency.setValueAtTime(2600, t); f.frequency.linearRampToValueAtTime(3300, t + dur * 0.5); f.frequency.linearRampToValueAtTime(2400, t + dur);
  s.connect(f).connect(g).connect(ac.destination); s.start(t); s.stop(t + dur + 0.05);
  env(g, t, 0.03, 0.5 * vol, dur * 0.7, dur * 0.3);
}

// getting hit
export function thud(vol = 1) {
  if (!ready()) return;
  const t = ac.currentTime, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = noise; f.type = 'lowpass'; f.frequency.value = 260;
  s.connect(f).connect(g).connect(ac.destination); s.start(t); s.stop(t + 0.4);
  env(g, t, 0.004, 0.9 * vol, 0.05, 0.3);
}
