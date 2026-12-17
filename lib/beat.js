// The song's beat, read from the seconds of it the server cuts for the Original: its tempo and where the beats fall,
// as one steady grid, for the count-in and the click while yam sings the line (yam, 2026-12-16: "we need to do a count
// in with the riht tempo. then while we record also play the metronome."). Its tempo can be given (yam, 2026-12-16:
// "now regarding the tempos - where do we take em from? cuz they're off sometime." → "do it."): looked up (tempo.mjs:
// ReccoBeats, else Deezer) or read from the whole song, the audio round the line then only says where the beats fall,
// the grid let stretch BEAT.drift.given of it. Pure: the server feeds it the mix, the tests synthetic drum tracks.
//
// How: an onset strength every 10 ms (how much louder each band got since the frame before, summed over bands on a
// log scale, the frame before widened across neighbouring bands so a voice's vibrato doesn't count), its
// autocorrelation for the tempo (leaning toward PRIOR, as listeners do), then the steady grid of that period whose
// beats land on the most onset strength (period and phase tried finely). A grid that doesn't stand out from the
// other phases (no clear beat: a rubato ballad, hiss) or whose beats don't keep landing on onsets (one lone hit then a
// held chord: one beat on it stands out of the phases just as well) → null. Measured 2026-12-16 on the Openings of 36
// well-known songs (the seconds the game pulls, the mix): the tempo right, or twice or half it, on 31; no beat on 2
// (Perfect, a 6/8 ballad; Let It Be's piano); off on 3 (All of Me read 96 for 63, Zombie 81.7 for 84, Ain't No
// Sunshine 74.6 for 79: the last two agree with the drums alone, so perhaps the lists are off). From the lag alone, a
// riff's pattern won on 5 (Take On Me's 1.5 beats, Wonderwall's 0.75); from the split's drums, 26 of 36.

import { fft, twiddles } from './melody.js';

export const BEAT = {
  size: 1024,      // samples per frame (64 ms at 16 kHz)
  hop: 160,        // samples between frames (10 ms at 16 kHz)
  bands: 36,       // log-spaced bands, low to high (Hz)
  low: 40,
  high: 7000,
  slowest: 50,     // BPM: the tempos looked for
  fastest: 220,
  prior: 120,      // BPM most songs' beat is felt near, and how far (octaves) the guess leans to it
  spread: 1,
  harmonics: [1, 2, 3, 4, 6, 8], // a beat's multiples that must repeat too (beats, bars): a riff's 1.5 or 0.75 beats don't
  sure: 2,         // a grid's onset strength over the average phase's at its period: less → no clear beat
  steady: 1.5,     // the onset strength its middle beat lands on, over the average: less → its beats don't keep landing
  least: 6,        // s of audio needed
  drift: { read: 0.04, given: 0.02 }, // how far the grid's period may stretch from the tempo read here, or given
};

const log2 = Math.log2;

/**
 * The onset strength of some audio, a value every BEAT.hop samples.
 * @param {Float32Array} samples mono @param {number} rate Hz
 * @returns {{ env: Float64Array, step: number, at: number }} step = s between values; at = the time (s from the
 *   audio's start) of the first value: an onset at `at + i * step` peaks at env[i]
 */
export function onsets(samples, rate, o = BEAT) {
  const n = o.size;
  const frames = Math.max(0, Math.floor((samples.length - n) / o.hop) + 1);
  const window = Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)));
  const tables = twiddles(n);
  const re = new Float64Array(n), im = new Float64Array(n);
  // band edges in FFT bins, log-spaced
  const edges = Array.from({ length: o.bands + 1 }, (_, b) => Math.max(1, Math.round(((o.low * (o.high / o.low) ** (b / o.bands)) * n) / rate)));
  const bands = [];
  let peak = 0;
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < n; i++) {
      re[i] = samples[f * o.hop + i] * window[i];
      im[i] = 0;
    }
    fft(re, im, tables);
    const row = new Float64Array(o.bands);
    for (let b = 0; b < o.bands; b++) {
      let sum = 0;
      for (let k = edges[b]; k < Math.max(edges[b] + 1, edges[b + 1]); k++) sum += Math.hypot(re[k], im[k]);
      row[b] = sum;
      if (sum > peak) peak = sum;
    }
    bands.push(row);
  }
  const floor = peak * 1e-4 + 1e-12;
  const level = bands.map(row => row.map(v => Math.log(v + floor)));
  const env = new Float64Array(frames);
  for (let f = 1; f < frames; f++) {
    const now = level[f], before = level[f - 1];
    let flux = 0;
    for (let b = 0; b < o.bands; b++) {
      const was = Math.max(before[b], before[b - 1] ?? -Infinity, before[b + 1] ?? -Infinity);
      if (now[b] > was) flux += now[b] - was;
    }
    env[f] = flux;
  }
  // only what stands out of the last half second's average
  const reach = Math.round((0.25 * rate) / o.hop);
  const out = new Float64Array(frames);
  let sum = 0;
  for (let f = 0; f < frames; f++) {
    sum += env[f];
    if (f - 2 * reach - 1 >= 0) sum -= env[f - 2 * reach - 1];
    const mean = sum / Math.min(f + 1, 2 * reach + 1);
    out[f] = Math.max(0, env[f] - mean);
  }
  // A click steps the flux up most as the frames' window slides over it, at three quarters into a frame (the window's
  // steepest rise), so it's heard a quarter frame after that frame's middle.
  return { env: out, step: o.hop / rate, at: (n / 2 + n / 4) / rate };
}

/** env at a fractional index, linear between values (0 outside). */
const sample = (env, x) => {
  const i = Math.floor(x), k = x - i;
  return (env[i] ?? 0) * (1 - k) + (env[i + 1] ?? 0) * k;
};

/** A light Gaussian blur (σ in values), so a beat played a hair early or late still lands on the grid. */
function blur(env, sigma) {
  const reach = Math.ceil(3 * sigma);
  const kernel = Array.from({ length: 2 * reach + 1 }, (_, i) => Math.exp(-0.5 * ((i - reach) / sigma) ** 2));
  const out = new Float64Array(env.length);
  for (let i = 0; i < env.length; i++) {
    let s = 0, w = 0;
    for (let j = -reach; j <= reach; j++) {
      const v = env[i + j];
      if (v === undefined) continue;
      s += v * kernel[j + reach];
      w += kernel[j + reach];
    }
    out[i] = s / w;
  }
  return out;
}

/**
 * The beat of some audio, when it's clear: one steady grid.
 * @param {Float32Array} samples mono @param {number} rate Hz
 * @returns {{ bpm: number, beat0: number, sure: number, clear: true } | null} beat0 = a beat's time (s from the
 *   audio's start), the first one in it; sure = the grid's onset strength over the average phase's; null when there's
 *   too little audio or no clear beat
 */
export function findBeat(samples, rate, o = BEAT) {
  const beat = readBeat(samples, rate, o);
  return beat?.clear ? beat : null;
}

/**
 * The beat of some audio, clear or the best guess at it (yam, 2026-12-16: "some song dont do the countdown, we have to
 * always do the countdown fix this once and for all": every Count-in yam went without was a song with no clear beat).
 * Measured that day on the 7 Openings yam sang with no beat read: the grid stood out of the other phases on 5 (2.2-4.2x
 * for 2) but its beats didn't keep landing on onsets (a soft piano or voice opening, the onsets between the beats
 * counting as much); Hey Jude's guess 73.8 BPM is the song's, A Sky Full of Stars' 93.3 isn't (125).
 * @param {number | null} [tempo] BPM given (looked up, or the whole song's): the grid at it, doubled or halved into
 *   BEAT.slowest..fastest, BEAT.drift.given either way; the audio only places the beats
 * @returns {{ bpm: number, beat0: number, sure: number, clear: boolean, given: boolean } | null} as findBeat's; clear =
 *   it passes BEAT.sure and BEAT.steady (else a guess); given = at a tempo given; null when there's too little audio,
 *   or nothing in it
 */
export function readBeat(samples, rate, o = BEAT, tempo = null) {
  if (samples.length < o.least * rate) return null;
  return beatIn(onsets(samples, rate, o), o, tempo);
}

/** The beat in an onset strength (`onsets`): as readBeat. */
export function beatIn({ env, step, at }, o = BEAT, tempo = null) {
  const T = env.length;
  const given = tempo > 0;
  const lag = given ? lagOf(tempo, step, o) : tempoLag(env, step, o);
  if (!lag || lag * 3 > T) return null;
  return gridAt(env, step, at, lag, given ? o.drift.given : o.drift.read, o, given);
}

/** A given tempo's beat in values of the onset strength, doubled or halved into the tempos looked for. */
function lagOf(bpm, step, o) {
  while (bpm > o.fastest) bpm /= 2;
  while (bpm < o.slowest) bpm *= 2;
  return 60 / bpm / step;
}

/** The tempo the audio itself says, as a lag in values of the onset strength (0: none). */
function tempoLag(env, step, o) {
  const T = env.length;
  // the tempo: the lag whose multiples (o.harmonics) repeat most in the autocorrelation, leaning toward the prior. A
  // lag alone picked a riff's pattern on 5 of 36 real songs (Take On Me's 1.5 beats, Wonderwall's 0.75); a beat's
  // multiples, the bars, repeat too, a riff's don't.
  const shortest = Math.floor(60 / o.fastest / step), longest = Math.ceil(60 / o.slowest / step);
  if (longest * 3 > T) return 0;
  const reach = Math.min(T - 1, longest * Math.max(...o.harmonics) + o.harmonics.length + 1);
  const ac = new Float64Array(reach + 2);
  for (let L = 1; L <= reach; L++) {
    let s = 0;
    for (let t = 0; t + L < T; t++) s += env[t] * env[t + L];
    ac[L] = s / (T - L);
  }
  const repeats = L => {
    let s = 0, n = 0;
    for (const h of o.harmonics) {
      const half = Math.ceil(h / 2); // L is whole frames: its multiple may sit h/2 frames either way
      if (h * L + half > T * 0.75) continue; // too little audio to compare that far
      let peak = 0;
      for (let d = -half; d <= half; d++) peak = Math.max(peak, ac[h * L + d] ?? 0);
      s += h === 1 ? ac[L] : peak;
      n++;
    }
    return n ? s / n : 0;
  };
  let lag = 0, best = -Infinity;
  for (let L = shortest; L <= longest; L++) {
    const weight = Math.exp(-0.5 * (log2(60 / (L * step) / o.prior) / o.spread) ** 2);
    const score = repeats(L) * weight;
    if (score > best && ac[L] >= ac[L - 1] && ac[L] >= ac[L + 1]) {
      best = score;
      lag = L;
    }
  }
  return lag;
}

/** The grid: the period within `drift` of that lag and the phase whose beats land on the most onset strength. */
function gridAt(env, step, at, lag, drift, o, given) {
  const T = env.length;
  const smooth = blur(env, 2);
  const strength = (period, phase) => {
    let s = 0, k = 0;
    for (let x = phase; x < T - 1; x += period, k++) s += sample(smooth, x);
    return k ? s / k : 0;
  };
  let grid = null;
  for (let period = lag * (1 - drift); period <= lag * (1 + drift); period += 0.02) {
    for (let phase = 0; phase < period; phase += 0.25) {
      const s = strength(period, phase);
      if (!grid || s > grid.s) grid = { period, phase, s };
    }
  }
  let mean = 0, count = 0;
  for (let phase = 0; phase < grid.period; phase += 0.25, count++) mean += strength(grid.period, phase);
  mean /= count;
  const sure = mean > 0 ? grid.s / mean : 0;
  // and its beats keep landing on onsets: the middle one's strength over the average frame's
  const beats = [];
  for (let x = grid.phase; x < T - 1; x += grid.period) beats.push(sample(smooth, x));
  beats.sort((a, b) => a - b);
  const average = smooth.reduce((a, b) => a + b, 0) / T;
  if (!(average > 0)) return null; // nothing heard
  const clear = sure >= o.sure && beats[beats.length >> 1] / average >= o.steady;
  return { bpm: 60 / (grid.period * step), beat0: at + grid.phase * step, sure, clear, given };
}
