// Loudness as people hear it (ITU-R BS.1770, the broadcast measure: K-weighted, in LUFS), the one measure for the song
// and for Your line, so the Duet can set one against the other (yam, 2026-12-18: "it seems like something is off with
// the volume when duet. like with some songs it works well and in some i only hear myself or some you only hear the
// original. not balanced."). Your line was brought to a fixed loudest sample: a click or a bump in it left the voice
// 19 dB under the rest of yam's takes; and the songs aren't alike either (YouTube turns a loud one down to its own
// level, never a quiet one up). The song's is read by the Mac as it reads the song (original.mjs); Your line's in the
// page (tone.js); `limit` keeps a voice brought up from clipping.

export const LOUDNESS = {
  block: 0.4,   // s a block is read over
  hop: 0.1,     // s between blocks (each overlaps the next by three quarters)
  floor: -70,   // LUFS: a block under it is silence
  below: 10,    // LU under the blocks' mean: a block under that is a pause (between words, before the song comes in)
  youtube: -14, // LUFS YouTube turns a louder song down to; a quieter one plays as it is
  least: 0.3,   // s of singing a voice's level is read from, at least
};

/** The peak limiter: a voice brought up never clips; its gain dips just ahead of a peak, comes back slowly. */
export const LIMIT = {
  ceiling: 0.9,   // the loudest sample after it
  attack: 0.005,  // s the gain starts dipping ahead of a peak
  release: 0.08,  // s it takes to come back up (time constant)
};

/** The K-weighting's two filters for a sample rate (libebur128's): the head's shelf, then the high-pass. */
export function kWeighting(rate) {
  let K = Math.tan((Math.PI * 1681.974450955533) / rate), Q = 0.7071752369554196;
  const Vh = 10 ** (3.999843853973347 / 20), Vb = Vh ** 0.4996667741545416;
  let a0 = 1 + K / Q + K * K;
  const shelf = { b: [(Vh + (Vb * K) / Q + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q + K * K) / a0], a: [(2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0] };
  K = Math.tan((Math.PI * 38.13547087602444) / rate);
  Q = 0.5003270373238773;
  a0 = 1 + K / Q + K * K;
  const high = { b: [1, -2, 1], a: [(2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0] };
  return [shelf, high];
}

/** One biquad over x into y (they may be the same array). */
function filter(x, { b, a }, y) {
  let z1 = 0, z2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i], out = b[0] * v + z1;
    z1 = b[1] * v - a[0] * out + z2;
    z2 = b[2] * v - a[1] * out;
    y[i] = out;
  }
}

/**
 * Each 400 ms block's loudness (LUFS; -Infinity for digital silence), one every 100 ms, over [from, to) s of the
 * channels as they're heard (summed: a mono sound heard from both sides is given twice).
 * @param {Float32Array[]} channels @param {number} rate @param {{ from?: number, to?: number }} [span]
 * @returns {number[]}
 */
export function blocks(channels, rate, { from = 0, to = Infinity } = {}) {
  const length = Math.min(...channels.map(ch => ch.length));
  const start = Math.max(0, Math.round(from * rate)), end = Math.min(length, Math.round(Math.min(to, length / rate) * rate));
  const hop = Math.round(LOUDNESS.hop * rate), per = Math.round(LOUDNESS.block / LOUDNESS.hop);
  const hops = Math.floor((end - start) / hop);
  if (!(hops >= per)) return [];
  const power = new Float64Array(hops); // the channels' mean squares, summed, each 100 ms
  const [shelf, high] = kWeighting(rate);
  const y = new Float64Array(end - start);
  for (const ch of channels) {
    filter(ch.subarray(start, end), shelf, y);
    filter(y, high, y);
    for (let h = 0; h < hops; h++) {
      let sum = 0;
      for (let i = h * hop; i < (h + 1) * hop; i++) sum += y[i] * y[i];
      power[h] += sum / hop;
    }
  }
  const out = [];
  for (let k = 0; k + per <= hops; k++) {
    let p = 0;
    for (let j = 0; j < per; j++) p += power[k + j];
    out.push(p > 0 ? -0.691 + 10 * Math.log10(p / per) : -Infinity);
  }
  return out;
}

/** The channels as they're heard: a mono one from both sides (the Web Audio speakers' rule), so it reads +3 dB. */
export const heardOf = channels => (channels.length === 1 ? [channels[0], channels[0]] : channels);

/**
 * A voice's loudness (LUFS, heard from both sides if it's mono) over the moments it sang: `sung`, [from, to] s, the
 * frames the game heard a note in. Pauses, breaths and a click between notes count for nothing (over yam's 177 stored
 * takes, reading the blocks instead was off by up to 17 dB, the standard's own gate by up to 9). null with under
 * LOUDNESS.least s of singing.
 * @param {Float32Array[]} channels @param {number} rate @param {[number, number][]} sung
 */
export function sungLevel(channels, rate, sung) {
  const heard = heardOf(channels), n = Math.min(...heard.map(ch => ch.length));
  const on = new Uint8Array(n);
  for (const [from, to] of sung) on.fill(1, Math.max(0, Math.round(from * rate)), Math.max(0, Math.min(n, Math.round(to * rate))));
  let count = 0;
  for (let i = 0; i < n; i++) count += on[i];
  if (count < LOUDNESS.least * rate) return null;
  const [shelf, high] = kWeighting(rate);
  const y = new Float64Array(n);
  let sum = 0;
  for (const ch of heard) {
    filter(ch.subarray(0, n), shelf, y);
    filter(y, high, y);
    for (let i = 0; i < n; i++) if (on[i]) sum += y[i] * y[i];
  }
  return sum > 0 ? -0.691 + 10 * Math.log10(sum / count) : null;
}

const meanOf = levels => -0.691 + 10 * Math.log10(levels.reduce((sum, l) => sum + 10 ** ((l + 0.691) / 10), 0) / levels.length);

/** The blocks BS.1770 counts: over the floor, then no more than LOUDNESS.below under their mean. */
function gated(levels) {
  const loud = levels.filter(l => l > LOUDNESS.floor);
  if (!loud.length) return [];
  const gate = meanOf(loud) - LOUDNESS.below;
  return loud.filter(l => l > gate);
}

/** BS.1770's integrated loudness (LUFS) of blocks: what YouTube goes by. null: silence. */
export function integrated(levels) {
  const kept = gated(levels);
  return kept.length ? meanOf(kept) : null;
}

/**
 * The song's line as YouTube plays it (LUFS): its loudness there, the song turned down to LOUDNESS.youtube if it's
 * louder over all. null without both.
 * @param {{ song?: number, line?: number } | null | undefined} loudness the Original's (original.mjs)
 */
export function playedLine(loudness) {
  const { song, line } = loudness ?? {};
  if (!Number.isFinite(song) || !Number.isFinite(line)) return null;
  return line + Math.min(0, LOUDNESS.youtube - song);
}

/** The least of a[i - r .. i + r], every i. */
function windowMin(a, r) {
  const n = a.length, out = new Float32Array(n), q = new Int32Array(n);
  let head = 0, tail = 0;
  for (let j = 0; j < n + r; j++) {
    if (j < n) {
      while (tail > head && a[q[tail - 1]] >= a[j]) tail--;
      q[tail++] = j;
    }
    const i = j - r;
    if (i < 0) continue;
    while (q[head] < i - r) head++;
    out[i] = a[q[head]];
  }
  return out;
}

/** The mean of a[i - r .. i + r] (as much of it as there is), every i. */
function windowMean(a, r) {
  const n = a.length, sums = new Float64Array(n + 1), out = new Float32Array(n);
  for (let i = 0; i < n; i++) sums[i + 1] = sums[i] + a[i];
  for (let i = 0; i < n; i++) {
    const lo = Math.max(0, i - r), hi = Math.min(n, i + r + 1);
    out[i] = (sums[hi] - sums[lo]) / (hi - lo);
  }
  return out;
}

/**
 * The channels made ready to play at `gain` without clipping: wherever a sample × gain would pass LIMIT.ceiling, the
 * samples around it are brought down (in place), the dip starting LIMIT.attack s ahead and easing back over
 * LIMIT.release s. Returns how far the loudest moment was brought down (dB, 0: nothing was).
 * @param {Float32Array[]} channels @param {number} rate @param {number} gain
 */
export function limit(channels, rate, gain) {
  const n = Math.min(...channels.map(ch => ch.length));
  const need = new Float32Array(n);
  let over = false;
  for (let i = 0; i < n; i++) {
    let peak = 0;
    for (const ch of channels) peak = Math.max(peak, Math.abs(ch[i]));
    const v = peak * gain;
    need[i] = v > LIMIT.ceiling ? LIMIT.ceiling / v : 1;
    if (v > LIMIT.ceiling) over = true;
  }
  if (!over) return 0;
  const reach = Math.max(1, Math.round(LIMIT.attack * rate));
  const eased = windowMean(windowMin(need, reach), reach); // never over need: each mean's parts are minima around i
  const back = 1 - Math.exp(-1 / (LIMIT.release * rate));
  let g = 1, least = 1;
  for (let i = 0; i < n; i++) {
    g = Math.min(eased[i], g + (1 - g) * back);
    least = Math.min(least, g);
    for (const ch of channels) ch[i] *= g;
  }
  return -20 * Math.log10(least);
}
