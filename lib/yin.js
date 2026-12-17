// Pitch of one frame of mono audio by YIN (de Cheveigné & Kawahara, 2002): the lag at which the
// signal best matches a shifted copy of itself is one period. Pure: shared by the browser's mic loop
// and the Node tests.

/** MIDI note number (A4 = 69) of a frequency, fractional. */
export const freqToMidi = freq => 69 + 12 * Math.log2(freq / 440);

/**
 * @param {Float32Array} buf mono samples, about 40 ms (2048 at 48 kHz)
 * @param {number} rate sample rate (Hz)
 * @param {{ threshold?: number, minFreq?: number, maxFreq?: number }} [opts]
 * @returns {{ freq: number, clarity: number } | null} null when there is no clear period (silence, noise, breath)
 */
export function detectPitch(buf, rate, { threshold = 0.15, minFreq = 70, maxFreq = 1100 } = {}) {
  const tauMin = Math.max(2, Math.floor(rate / maxFreq));
  const tauMax = Math.min(Math.floor(buf.length / 2), Math.ceil(rate / minFreq));
  if (tauMax <= tauMin + 1) return null;
  const width = buf.length - tauMax;

  // Difference function, then the cumulative mean normalised difference d'(τ) = d(τ)·τ / Σ d(1..τ).
  const d = new Float32Array(tauMax + 1);
  for (let tau = 1; tau <= tauMax; tau++) {
    let sum = 0;
    for (let i = 0; i < width; i++) {
      const x = buf[i] - buf[i + tau];
      sum += x * x;
    }
    d[tau] = sum;
  }
  let running = 0;
  for (let tau = 1; tau <= tauMax; tau++) {
    running += d[tau];
    d[tau] = running > 0 ? (d[tau] * tau) / running : 1;
  }

  // The first dip under the threshold, followed down to its bottom.
  let tau = tauMin;
  for (; tau < tauMax; tau++) {
    if (d[tau] < threshold) {
      while (tau + 1 < tauMax && d[tau + 1] < d[tau]) tau++;
      break;
    }
  }
  if (tau >= tauMax) return null;

  // Parabolic interpolation around the bottom for a sub-sample period.
  const a = d[tau - 1], b = d[tau], c = d[tau + 1];
  const curve = a + c - 2 * b;
  const shift = curve > 0 ? (a - c) / (2 * curve) : 0;
  return { freq: rate / (tau + shift), clarity: 1 - b };
}
