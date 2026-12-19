// Sound effects and a synthesized "Jingle Bells" (J. Pierpont, 1857 — public domain)
// whose tempo follows the game speed.

let ctx, master, musicGain, sfxGain, noiseBuf;

function ensure() {
  if (ctx) return ctx;
  ctx = new AudioContext();
  master = ctx.createGain();
  master.gain.value = 0.8;
  master.connect(ctx.destination);
  musicGain = ctx.createGain();
  musicGain.gain.value = 0;
  musicGain.connect(master);
  sfxGain = ctx.createGain();
  sfxGain.connect(master);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return ctx;
}

function tone(freq, t, dur, type, vol, dest) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0008, t + Math.max(dur, 0.05));
  o.connect(g).connect(dest);
  o.start(t);
  o.stop(t + Math.max(dur, 0.05) + 0.02);
}

function bell(t, vol) {
  const src = ctx.createBufferSource(), hp = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = noiseBuf;
  hp.type = 'highpass';
  hp.frequency.value = 7000;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0005, t + 0.09);
  src.connect(hp).connect(g).connect(musicGain);
  src.start(t);
  src.stop(t + 0.1);
}

// ---------- Song data ----------
const SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function freq(name) {
  const m = /^([A-G])(#|b)?(\d)$/.exec(name);
  const midi = 12 * (Number(m[3]) + 1) + SEMI[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// Each bar: "NOTE:beats" tokens (R = rest). 4 beats per bar.
const CHORUS_A = ['B4:1 B4:1 B4:2', 'B4:1 B4:1 B4:2', 'B4:1 D5:1 G4:1.5 A4:.5', 'B4:4'];
const BARS = [
  // Verse
  'D4:1 B4:1 A4:1 G4:1', 'D4:3 D4:.5 D4:.5', 'D4:1 B4:1 A4:1 G4:1', 'E4:4',
  'E4:1 C5:1 B4:1 A4:1', 'F#4:4', 'D5:1 D5:1 C5:1 A4:1', 'B4:4',
  'D4:1 B4:1 A4:1 G4:1', 'D4:4', 'D4:1 B4:1 A4:1 G4:1', 'E4:3 E4:1',
  'E4:1 C5:1 B4:1 A4:1', 'D5:1 D5:1 D5:1 D5:1', 'E5:1 D5:1 C5:1 A4:1', 'G4:2 R:2',
  // Chorus
  ...CHORUS_A,
  'C5:1 C5:1 C5:1.5 C5:.5', 'C5:1 B4:1 B4:1 B4:.5 B4:.5', 'B4:1 A4:1 A4:1 B4:1', 'A4:2 D5:2',
  ...CHORUS_A,
  'C5:1 C5:1 C5:1.5 C5:.5', 'C5:1 B4:1 B4:1 B4:.5 B4:.5', 'D5:1 D5:1 C5:1 A4:1', 'G4:4',
];
const CHORDS = 'G G G C C D D G G G G C C D D G G G G G C G A D G G G G C G D G'.split(' ');
const CHORD_ROOT = { G: 'G2', C: 'C3', D: 'D3', A: 'A2' };

const STEPS = BARS.length * 8; // eighth-note steps
const melody = new Array(STEPS).fill(null);
BARS.forEach((bar, b) => {
  let step = b * 8;
  for (const tok of bar.split(' ')) {
    const [n, beats] = tok.split(':');
    if (n !== 'R') melody[step] = [freq(n), Number(beats)];
    step += Number(beats) * 2;
  }
});

// ---------- Music scheduler ----------
let playing = false, step = 0, nextTime = 0, bpm = 96;

function scheduleStep(s, t) {
  const spb = 60 / bpm;
  const m = melody[s];
  if (m) {
    tone(m[0], t, m[1] * spb * 0.95, 'triangle', 0.16, musicGain);
    tone(m[0] * 2, t, 0.25, 'sine', 0.035, musicGain);
  }
  const root = freq(CHORD_ROOT[CHORDS[Math.floor(s / 8)]]);
  const inBar = s % 8;
  if (inBar === 0) tone(root, t, spb * 1.6, 'triangle', 0.22, musicGain);
  if (inBar === 4) tone(root * 1.5, t, spb * 1.6, 'triangle', 0.18, musicGain);
  if (inBar === 2 || inBar === 6) {
    // Off-beat "oom-pah" chord stab
    for (const r of [2, 2 * 1.26, 2 * 1.5]) tone(root * r, t, spb * 0.4, 'sine', 0.045, musicGain);
  }
  bell(t, s % 2 === 0 ? 0.05 : 0.025);
}

export const music = {
  start() {
    ensure();
    ctx.resume();
    playing = true;
    step = 0;
    nextTime = ctx.currentTime + 0.1;
    musicGain.gain.cancelScheduledValues(ctx.currentTime);
    musicGain.gain.setValueAtTime(0.55, ctx.currentTime);
  },
  stop() {
    playing = false;
    if (!ctx) return;
    musicGain.gain.cancelScheduledValues(ctx.currentTime);
    musicGain.gain.setValueAtTime(musicGain.gain.value, ctx.currentTime);
    musicGain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.3);
  },
  setTempo(b) { bpm = b; },
  // Call every frame: schedules notes slightly ahead so timing stays tight.
  tick() {
    if (!playing || !ctx || ctx.state !== 'running') return;
    if (nextTime < ctx.currentTime - 0.05) nextTime = ctx.currentTime + 0.02; // recover after a stall
    while (nextTime < ctx.currentTime + 0.15) {
      scheduleStep(step, nextTime);
      nextTime += 30 / bpm;
      step = (step + 1) % STEPS;
    }
  },
  pause() { ctx?.suspend(); },
  resume() { ctx?.resume(); },
};

export const sfx = {
  drop() { ensure(); tone(700, ctx.currentTime, 0.1, 'triangle', 0.06, sfxGain); },
  deliver() { ensure(); [1568, 2093, 2637].forEach((f, i) => tone(f, ctx.currentTime + i * 0.05, 0.25, 'sine', 0.08, sfxGain)); },
  miss() { ensure(); tone(130, ctx.currentTime, 0.25, 'square', 0.05, sfxGain); },
  over(perfect) {
    ensure();
    const notes = perfect ? [523, 659, 784, 1047, 1319] : [784, 659, 523, 392];
    notes.forEach((f, i) => tone(f, ctx.currentTime + i * 0.14, 0.45, 'triangle', 0.12, sfxGain));
  },
};
