// The Original: the singer's line in a few seconds of a song. Frame by frame, the strongest pitch by harmonic
// summation (every spectral peak votes for the pitches it could be a harmonic of), then tidied: quiet frames
// dropped, octave slips folded back, blips removed. Pure: the server feeds it the song's audio, the tests
// synthetic mixes. (Weighting the spectrum toward what's panned to the centre lost the voice on real songs,
// with their stereo reverb and doubled vocals: it reads the plain mix.)

export const MELODY = {
  size: 2048,   // samples per frame (128 ms at 16 kHz)
  hop: 256,     // samples between frames (16 ms at 16 kHz)
  low: 50,      // MIDI D3: the lowest melody note looked for (a bass sits under it; a lower voice reads an octave up)
  high: 84,     // MIDI C6: the highest
  harmonics: 8, // harmonics summed per candidate pitch
  decay: 0.8,   // weight of each next harmonic
  voiced: 0.3,  // a frame is sung from this share of the loud frames' strength (their 90th percentile)
  minRun: 5,    // frames: shorter sung stretches are dropped (≈ 80 ms)
};

const BINS_PER_SEMITONE = 10;
const toMidi = f => 69 + 12 * Math.log2(f / 440);

/** Twiddle tables for an n-point FFT: cos and sin of −2πj/n. */
export function twiddles(n) {
  const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
  for (let j = 0; j < n / 2; j++) {
    cos[j] = Math.cos((2 * Math.PI * j) / n);
    sin[j] = -Math.sin((2 * Math.PI * j) / n);
  }
  return { cos, sin };
}

/** In-place radix-2 FFT (re, im: length a power of two). */
export function fft(re, im, { cos, sin }) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const stride = n / len;
    for (let k = 0; k < half; k++) {
      const wr = cos[k * stride], wi = sin[k * stride];
      for (let i = k; i < n; i += len) {
        const j = i + half;
        const xr = re[j] * wr - im[j] * wi;
        const xi = re[j] * wi + im[j] * wr;
        re[j] = re[i] - xr;
        im[j] = im[i] - xi;
        re[i] += xr;
        im[i] += xi;
      }
    }
  }
}

/** Magnitude spectra of two frames in one FFT (the first as the real part, the second imaginary, split after). */
function spectra(samples, atA, atB, window, tables, re, im, a, b) {
  const n = window.length;
  for (let i = 0; i < n; i++) {
    re[i] = (samples[atA + i] ?? 0) * window[i];
    im[i] = atB == null ? 0 : (samples[atB + i] ?? 0) * window[i];
  }
  fft(re, im, tables);
  for (let k = 0; k <= n / 2; k++) {
    const m = (n - k) % n;
    a[k] = Math.hypot((re[k] + re[m]) / 2, (im[k] - im[m]) / 2);
    b[k] = Math.hypot((im[k] + im[m]) / 2, (re[m] - re[k]) / 2);
  }
}

/** Spectral peaks between 60 Hz and 4 kHz, within 40 dB of the frame's loudest: [Hz, magnitude][]. */
function peaks(mag, rate, n) {
  const lo = Math.max(1, Math.ceil((60 * n) / rate));
  const hi = Math.min(mag.length - 2, Math.floor((4000 * n) / rate));
  let max = 0;
  for (let k = lo; k <= hi; k++) max = Math.max(max, mag[k]);
  const floor = max * 0.01;
  const out = [];
  for (let k = lo; k <= hi; k++) {
    const a = mag[k - 1], b = mag[k], c = mag[k + 1];
    if (!(b > floor && b > a && b >= c)) continue;
    // Parabolic fit on log magnitude: the true frequency between bins.
    const la = Math.log(a + 1e-12), lb = Math.log(b), lc = Math.log(c + 1e-12);
    const d = la - 2 * lb + lc;
    const p = d < 0 ? (0.5 * (la - lc)) / d : 0;
    out.push([((k + p) * rate) / n, Math.exp(lb - 0.25 * (la - lc) * p)]);
  }
  return out;
}

/** Salience of every candidate pitch (10 bins a semitone): each peak votes for the pitches it is a harmonic of. */
function salience(list, o, out) {
  out.fill(0);
  const bins = out.length;
  for (const [f, a] of list) {
    let weight = a;
    for (let h = 1; h <= o.harmonics; h++, weight *= o.decay) {
      const m = toMidi(f / h);
      if (m < o.low - 0.5) break;
      if (m > o.high + 0.5) continue;
      const c = (m - o.low) * BINS_PER_SEMITONE;
      const from = Math.max(0, Math.ceil(c - 5)), to = Math.min(bins - 1, Math.floor(c + 5));
      for (let b = from; b <= to; b++) {
        const w = Math.cos((Math.PI / 2) * ((b - c) / 5));
        out[b] += weight * w * w;
      }
    }
  }
}

/** One frame's strongest pitch (MIDI, refined between bins) and how strong it is. */
function strongest(mag, rate, n, o, sal) {
  salience(peaks(mag, rate, n), o, sal);
  let best = 0;
  for (let b = 1; b < sal.length; b++) if (sal[b] > sal[best]) best = b;
  const a = sal[best - 1] ?? sal[best], b = sal[best], c = sal[best + 1] ?? sal[best];
  const d = a - 2 * b + c;
  const p = d < 0 ? (0.5 * (a - c)) / d : 0;
  return { midi: o.low + (best + p) / BINS_PER_SEMITONE, strength: b };
}

const median = list => {
  const s = [...list].sort((x, y) => x - y);
  return s.length ? s[s.length >> 1] : null;
};

/**
 * The singer's line in some audio.
 * @param {Float32Array} samples mono @param {number} rate Hz
 * @returns {{ first: number, hop: number, pitches: (number|null)[] }} first = the first frame's middle (s from the
 *   audio's start), hop in seconds; a pitch (MIDI, fractional) per frame, null when unsung
 */
export function melodyLine(samples, rate, opts = {}) {
  const o = { ...MELODY, ...opts };
  const n = o.size;
  const window = Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)));
  const tables = twiddles(n);
  const re = new Float64Array(n), im = new Float64Array(n);
  const magA = new Float64Array(n / 2 + 1), magB = new Float64Array(n / 2 + 1);
  const sal = new Float64Array((o.high - o.low) * BINS_PER_SEMITONE + 1);
  const frames = Math.max(0, Math.floor((samples.length - n) / o.hop) + 1);
  const raw = [];
  for (let f = 0; f < frames; f += 2) {
    const pair = f + 1 < frames;
    spectra(samples, f * o.hop, pair ? (f + 1) * o.hop : null, window, tables, re, im, magA, magB);
    raw.push(strongest(magA, rate, n, o, sal));
    if (pair) raw.push(strongest(magB, rate, n, o, sal));
  }

  // Sung frames: from a share of the loud frames' strength.
  const strengths = raw.map(r => r.strength).sort((x, y) => x - y);
  const loud = strengths[Math.floor(strengths.length * 0.9)] ?? 0;
  let pitches = raw.map(r => (loud > 0 && r.strength >= o.voiced * loud ? r.midi : null));

  // A 5-frame median over sung neighbours: single-frame slips go.
  pitches = pitches.map((m, i) => {
    if (m == null) return null;
    const near = pitches.slice(Math.max(0, i - 2), i + 3).filter(v => v != null);
    return near.length >= 3 ? median(near) : m;
  });

  // Octave slips: a frame far from its half-second neighbourhood moves an octave toward it.
  const reach = Math.round(0.5 / (o.hop / rate));
  pitches = pitches.map((m, i) => {
    if (m == null) return null;
    const around = median(pitches.slice(Math.max(0, i - reach), i + reach + 1).filter(v => v != null));
    if (around == null) return m;
    if (m - around > 7) return m - 12;
    if (around - m > 7) return m + 12;
    return m;
  });

  // Blips: sung stretches shorter than minRun frames (a jump over a semitone starts a new stretch).
  let start = 0;
  for (let i = 1; i <= pitches.length; i++) {
    const breaks = i === pitches.length || pitches[i] == null || pitches[i - 1] == null || Math.abs(pitches[i] - pitches[i - 1]) > 1;
    if (!breaks) continue;
    if (pitches[start] != null && i - start < o.minRun) for (let j = start; j < i; j++) pitches[j] = null;
    start = i;
  }

  return { first: n / 2 / rate, hop: o.hop / rate, pitches: pitches.map(m => (m == null ? null : Math.round(m * 100) / 100)) };
}

/**
 * The sung frames of a line between two song times (s), as the key code takes them: { t, midi, w }.
 * @param {{ from: number, hop: number, pitches: (number|null)[] }} line from = the song time of the first pitch
 */
export function sungFrames(line, start = -Infinity, end = Infinity) {
  const out = [];
  line.pitches.forEach((midi, i) => {
    const t = line.from + i * line.hop;
    if (midi != null && t >= start && t <= end) out.push({ t, midi, w: line.hop });
  });
  return out;
}
