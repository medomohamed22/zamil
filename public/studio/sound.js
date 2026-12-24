/*
 * Background music and sound effects made of numbers: no recordings, so nothing to license.
 * makeMusic(style, seconds) and addSounds(...) fill stereo Float32 arrays at 44.1 kHz.
 */
/* global self */
(() => {
  const SR = 44100;
  const hz = (n) => 440 * 2 ** ((n - 69) / 12);
  const STYLES = {
    calm: { bpm: 72, chords: [[57, 60, 64, 67], [53, 57, 60, 64], [48, 55, 60, 64], [55, 59, 62, 67]], pad: 0.5, pluck: 0.35, kick: 0, hat: 0, bass: 0.25 },
    upbeat: { bpm: 118, chords: [[60, 64, 67], [55, 59, 62], [57, 60, 64], [53, 57, 60]], pad: 0.22, pluck: 0.42, kick: 0.85, hat: 0.3, clap: 0.4, bass: 0.45 },
    corporate: { bpm: 100, chords: [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]], pad: 0.35, pluck: 0.45, kick: 0.5, hat: 0.15, bass: 0.35 },
    epic: { bpm: 88, chords: [[50, 57, 62, 65], [46, 53, 58, 62], [53, 57, 60, 65], [48, 55, 60, 64]], pad: 0.6, pluck: 0.2, kick: 1, hat: 0.08, clap: 0.25, bass: 0.6 },
    lofi: { bpm: 78, chords: [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [55, 59, 62, 65]], pad: 0.4, pluck: 0.3, kick: 0.6, hat: 0.2, clap: 0.25, bass: 0.4 },
    tech: { bpm: 124, chords: [[57, 60, 64], [57, 60, 65], [55, 59, 62], [53, 57, 60]], pad: 0.18, pluck: 0.5, kick: 0.9, hat: 0.35, clap: 0.3, bass: 0.55 },
  };
  self.MUSIC_STYLES = Object.keys(STYLES);

  let seed = 7;
  const noise = () => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x3fffffff) - 1;
  /** Add a sound: f(time since start) for `len` seconds. pan −1…1 */
  const add = (L, R, at, len, vol, f, pan = 0) => {
    const from = Math.max(0, Math.floor(at * SR)), to = Math.min(L.length, Math.floor((at + len) * SR));
    const l = vol * Math.min(1, 1 - pan), r = vol * Math.min(1, 1 + pan);
    for (let i = from; i < to; i++) {
      const v = f((i - from) / SR);
      L[i] += v * l;
      R[i] += v * r;
    }
  };
  const tau = 2 * Math.PI;
  const kick = (t) => Math.sin(tau * (45 * t + 22 * (1 - Math.exp(-t * 28)) * 0.35)) * Math.exp(-t * 7);
  const hat = (t) => noise() * Math.exp(-t * 70);
  const clap = (t) => noise() * (Math.exp(-t * 22) * 0.8 + (t < 0.03 ? Math.abs(Math.sin(t * 320)) : 0));

  self.makeMusic = (style, seconds, volume = 0.5) => {
    const s = STYLES[style];
    const n = Math.ceil(seconds * SR), L = new Float32Array(n), R = new Float32Array(n);
    if (!s) return [L, R];
    seed = 7;
    const beat = 60 / s.bpm, bar = beat * 4;
    for (let b = 0, at = 0; at < seconds; b++, at += bar) {
      const chord = s.chords[b % s.chords.length];
      const full = b > 0 || seconds < bar * 3; // the first bar is lighter
      for (const [i, note] of chord.entries()) {
        const f = hz(note);
        add(L, R, at, bar + 0.4, (s.pad * 0.13), (t) => {
          const env = Math.min(1, t / 0.5) * Math.min(1, Math.max(0, bar + 0.4 - t) / 0.5);
          return (Math.sin(tau * f * t) + 0.5 * Math.sin(tau * f * 1.004 * t) + 0.25 * Math.sin(tau * 2 * f * t)) * env;
        }, i % 2 ? 0.4 : -0.4);
      }
      const root = hz(chord[0] - 12);
      for (let q = 0; q < 8; q++) {
        const qa = at + (q * beat) / 2;
        const note = hz(chord[(q * 2 + (q > 3 ? 1 : 0)) % chord.length] + 12);
        add(L, R, qa, 0.7, s.pluck * 0.2, (t) => (Math.sin(tau * note * t) + 0.3 * Math.sin(tau * note * 2 * t)) * Math.exp(-t * 6) * Math.min(1, t * 200), q % 2 ? 0.35 : -0.35);
        if (full && q % 2 === 0) add(L, R, qa, beat * 0.9, s.bass * 0.34, (t) => (Math.sin(tau * root * t) + 0.2 * Math.sin(tau * root * 2 * t)) * Math.exp(-t * 2.4) * Math.min(1, t * 120));
        if (full && s.hat) add(L, R, qa + (q % 2 ? 0 : beat / 4), 0.07, s.hat * 0.16, hat, 0.2);
        if (full && s.kick && q % 4 === 0) add(L, R, qa, 0.45, s.kick * 0.5, kick);
        if (full && s.clap && q % 4 === 2) add(L, R, qa, 0.18, s.clap * 0.22, clap);
      }
    }
    for (let i = 0; i < n; i++) {
      const t = i / SR, g = volume * Math.min(1, t / 0.4) * Math.min(1, Math.max(0, seconds - t) / 1.2);
      L[i] = Math.tanh(L[i] * 1.1) * g;
      R[i] = Math.tanh(R[i] * 1.1) * g;
    }
    return [L, R];
  };

  const FX = {
    whoosh: [0.55, (t) => noise() * Math.sin((Math.PI * t) / 0.55) ** 2 * 0.5],
    pop: [0.12, (t) => Math.sin(tau * (420 + 900 * t * 8) * t) * Math.exp(-t * 32)],
    ding: [1.1, (t) => (Math.sin(tau * 1318 * t) + 0.5 * Math.sin(tau * 2637 * t)) * Math.exp(-t * 4.5) * 0.5],
    hit: [0.9, (t) => kick(t) * 1.2 + noise() * Math.exp(-t * 30) * 0.4],
    click: [0.05, (t) => noise() * Math.exp(-t * 160)],
    rise: [1.4, (t) => Math.sin(tau * (180 * t + 260 * t * t)) * (t / 1.4) ** 2 * 0.4],
    success: [0.9, (t) => (Math.sin(tau * (t < 0.14 ? 784 : t < 0.28 ? 988 : 1318) * t) * Math.exp(-Math.max(0, t - 0.28) * 5)) * 0.4],
  };
  self.SOUNDS = Object.keys(FX);
  self.addSounds = ([L, R], sounds) => {
    for (const s of sounds ?? []) {
      const fx = FX[s.kind];
      if (fx) add(L, R, Number(s.at) || 0, fx[0], s.volume ?? 0.6, fx[1]);
    }
  };
})();
