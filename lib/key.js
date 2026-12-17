// The key of the singing: a duration-weighted pitch-class histogram correlated with the 24 major and
// minor key profiles (Krumhansl–Schmuckler, Krumhansl–Kessler weights), and the Tracker that decides
// when the singing is over and the key locks. Pure: the browser feeds it mic frames, the tests synthetic ones.

/** Note names while nothing is locked (the spellings a tuner shows). */
export const PITCH_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const SHARPS = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const FLATS = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
const MAJOR_TONICS = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const MINOR_TONICS = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'B♭', 'B'];
const FLAT_MAJORS = new Set([1, 3, 5, 8, 10]); // D♭ E♭ F A♭ B♭: written with flats

/** Krumhansl & Kessler (1982) probe-tone profiles, tonic first. */
export const PROFILES = {
  major: [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88],
  minor: [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17],
};
const STEPS = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] };

export const pitchClass = midi => ((Math.round(midi) % 12) + 12) % 12;
export const keyName = (tonic, mode) => `${(mode === 'major' ? MAJOR_TONICS : MINOR_TONICS)[tonic]} ${mode}`;

/** A key's note: its tonic as the key writes it, no major or minor (yam, 2026-12-15: "why minor/major? its the note."). */
export const tonicName = key => (key.mode === 'major' ? MAJOR_TONICS : MINOR_TONICS)[key.tonic];
export const scaleOf = (tonic, mode) => STEPS[mode].map(step => (tonic + step) % 12);

/** The 12 note names as this key writes them (sharps or flats, from its relative major). */
export function spelling({ tonic, mode }) {
  const major = mode === 'major' ? tonic : (tonic + 3) % 12;
  // E♭ minor's relative major is G♭/F♯ (named F♯), so its own flat name decides: the tonic never reads D♯.
  const flatName = (mode === 'major' ? MAJOR_TONICS : MINOR_TONICS)[tonic].includes('♭');
  return FLAT_MAJORS.has(major) || flatName ? FLATS : SHARPS;
}

function pearson(x, y) {
  let mx = 0, my = 0;
  for (let i = 0; i < 12; i++) { mx += x[i]; my += y[i]; }
  mx /= 12; my /= 12;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < 12; i++) {
    const dx = x[i] - mx, dy = y[i] - my;
    sxy += dx * dy; sxx += dx * dx; syy += dy * dy;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
}

/**
 * The best-matching key for a pitch-class histogram.
 * @param {number[]} hist 12 weights, C first
 * @returns {{ tonic: number, mode: 'major'|'minor', name: string, scale: number[], r: number, margin: number } | null}
 */
export function findKey(hist) {
  if (!(hist.reduce((s, v) => s + v, 0) > 0)) return null;
  const ranked = [];
  for (const mode of ['major', 'minor']) {
    const profile = PROFILES[mode];
    for (let tonic = 0; tonic < 12; tonic++) {
      const rotated = Array.from({ length: 12 }, (_, pc) => profile[(pc - tonic + 12) % 12]);
      ranked.push({ tonic, mode, r: pearson(hist, rotated) });
    }
  }
  ranked.sort((a, b) => b.r - a.r);
  const [best, second] = ranked;
  return { tonic: best.tonic, mode: best.mode, name: keyName(best.tonic, best.mode), scale: scaleOf(best.tonic, best.mode), r: best.r, margin: best.r - second.r };
}

/**
 * The singer's tuning: the weighted circular mean of each frame's distance from the nearest semitone,
 * in semitones (−0.5..0.5). Someone singing in tune with themselves but 40 cents flat still reads right.
 * @param {{ midi: number, w: number }[]} frames
 */
export function tuningOffset(frames) {
  let s = 0, c = 0;
  for (const { midi, w } of frames) {
    s += Math.sin(2 * Math.PI * midi) * w;
    c += Math.cos(2 * Math.PI * midi) * w;
  }
  return s === 0 && c === 0 ? 0 : Math.atan2(s, c) / (2 * Math.PI);
}

/** Duration-weighted pitch-class histogram of the frames, after taking the singer's tuning out. */
export function histogram(frames, offset = tuningOffset(frames)) {
  const hist = new Array(12).fill(0);
  for (const { midi, w } of frames) hist[pitchClass(midi - offset)] += w;
  return hist;
}

/**
 * How far the Singing sat from the Original (the singer's own line): the Offset, the shift in semitones that best
 * lays the singing's pitch classes over the original's (Pearson over the 12 rotations). Same line, so it reads
 * as a transposition: no key names to mix up (a relative minor, a fifth).
 * @param {number[]} sung @param {number[]} original 12-bin histograms, C first
 * @returns {{ offset: number, r: number, margin: number } | null} offset −5..+6 = the original − the singing
 *   (+2: sung 2 semitones low); r the fit at it; margin how far it beats the next-best shift
 */
export function compare(sung, original) {
  const total = h => h.reduce((s, v) => s + v, 0);
  if (!(total(sung) > 0) || !(total(original) > 0)) return null;
  const fits = Array.from({ length: 12 }, (_, shift) => pearson(sung, Array.from({ length: 12 }, (_, pc) => original[(pc + shift) % 12])));
  const order = fits.map((r, shift) => ({ r, shift })).sort((a, b) => b.r - a.r);
  const [best, second] = order;
  return { offset: best.shift > 6 ? best.shift - 12 : best.shift, r: best.r, margin: best.r - second.r };
}

/** The key `offset` semitones up (down when negative), same mode. */
export function transposeKey(key, offset) {
  const tonic = (((key.tonic + offset) % 12) + 12) % 12;
  return { tonic, mode: key.mode, name: keyName(tonic, key.mode), scale: scaleOf(tonic, key.mode) };
}

export const TRACKER_DEFAULTS = {
  minVoiced: 1.8, // s of steady singing that fills the ring: enough for a sure key
  maxRate: 18,    // semitones/s: faster pitch movement is a slide between notes, not a note
};

/**
 * Collects the singing frame by frame; `lock()` fixes the key. It never locks by itself: yam locks by hand (yam,
 * 2026-12-15: "remove the auto lock timeout"; it used to lock after a pause, or at 20 s).
 */
export class Tracker {
  constructor(opts = {}) {
    this.opts = { ...TRACKER_DEFAULTS, ...opts };
    this.reset();
  }

  reset() {
    this.frames = [];
    this.voiced = 0;
    this.prev = null;
    this.locked = null;
  }

  /**
   * One analysis frame. Steady frames (still on a note) are what the key is read from.
   * @param {number} t time (s) @param {number} dt the frame's duration (s) @param {number|null} midi null when unvoiced
   * @returns {number|null} the frame's pitch, or null
   */
  push(t, dt, midi) {
    if (this.locked) return null;
    if (midi == null || !Number.isFinite(midi)) {
      this.prev = null;
      return null;
    }
    const steady = this.prev != null && Math.abs(midi - this.prev) <= this.opts.maxRate * dt;
    this.prev = midi;
    if (steady) {
      this.frames.push({ t, midi, w: dt });
      this.voiced += dt;
    }
    return midi;
  }

  /** The key the singing points to so far, with its histogram and the singer's tuning (null before any steady singing). */
  estimate() {
    if (!this.frames.length) return null;
    const tuning = tuningOffset(this.frames);
    const hist = histogram(this.frames, tuning);
    const key = findKey(hist);
    return key && { ...key, hist, tuning };
  }

  /** Locks the key on whatever was sung (by hand: Space or the Listening button). Null when nothing steady was sung. */
  lock() {
    this.locked ??= this.estimate();
    return this.locked;
  }

  /** 0..1 toward enough singing for a sure key (the ring; full, the button says to lock it in). */
  get progress() {
    return Math.min(1, this.voiced / this.opts.minVoiced);
  }
}
