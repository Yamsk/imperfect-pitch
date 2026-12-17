// The game's own sounds (yam, 2026-12-16: "lets also add more game juice / satisfactory so loss/wins feel bigger. and
// depending on how big the margin is.."): the Scorecard's ticks as the points count up, and the call's sting, made on
// the spot (no files) on their own AudioContext, under the song. A win's sting climbs, more and higher the bigger its
// Grade; a loss's falls, lower and slower the bigger its miss. In the song's key when it's known (`tonic`), so it sits
// with the track still playing. Its AudioContext is passed in, so Node tests it.
import { midiToHz } from './tone.js';

export const SFX = {
  level: 0.2, // the loudest a sound gets
  tick: { from: 72, to: 96, length: 0.05, level: 0.35 }, // a tick's note (MIDI) as its part fills, s, × level
  // each Grade's sting: its notes (semitones from the tonic, in order), from which octave's tonic (MIDI of C), s
  // between them, the wave, s the last one rings, semitones it bends by as it rings, and a sparkle after (a win's best)
  stings: {
    perfect: { notes: [0, 4, 7, 12, 16, 19, 24], base: 72, gap: 0.065, wave: 'triangle', ring: 1, sparkle: [28, 31, 36, 40] },
    great: { notes: [0, 4, 7, 12], base: 72, gap: 0.08, wave: 'triangle', ring: 0.7 },
    good: { notes: [7, 12], base: 72, gap: 0.11, wave: 'sine', ring: 0.5 },
    close: { notes: [4, 1], base: 60, gap: 0.18, wave: 'triangle', ring: 0.45 },
    missed: { notes: [3, 2, 1, 0], base: 48, gap: 0.22, wave: 'sawtooth', ring: 0.7, bend: -1 },
    way: { notes: [0, -7], base: 48, gap: 0.3, wave: 'sawtooth', ring: 1, bend: -7 },
  },
};

export class Sfx {
  /** @param {() => AudioContext} [context] makes the AudioContext (first used inside a click, so it may sound) */
  constructor(context = () => new AudioContext()) {
    this.context = context;
    this.ctx = null;
  }

  /** Its AudioContext, made and woken on first use. */
  wake() {
    const ctx = (this.ctx ??= this.context());
    ctx.resume?.()?.catch?.(() => {});
    return ctx;
  }

  /** A tick as a part counts up: higher the fuller it is (share 0..1). */
  tick(share) {
    const ctx = this.wake();
    const { from, to, length, level } = SFX.tick;
    this.note(midiToHz(from + (to - from) * Math.max(0, Math.min(1, share))), ctx.currentTime + 0.005, length, 'triangle', SFX.level * level);
  }

  /** The call's sting, for its Grade, in the key whose tonic is `tonic` (a pitch class; C with none). */
  sting(grade, tonic = 0) {
    const s = SFX.stings[grade];
    if (!s) return;
    const ctx = this.wake();
    const t0 = ctx.currentTime + 0.01;
    s.notes.forEach((n, i) => {
      const last = i === s.notes.length - 1;
      this.note(midiToHz(s.base + tonic + n), t0 + i * s.gap, last ? s.ring : s.gap * 1.8, s.wave, SFX.level, last ? s.bend ?? 0 : 0);
    });
    s.sparkle?.forEach((n, i) => this.note(midiToHz(s.base + tonic + n), t0 + s.notes.length * s.gap + i * 0.06, 0.25, 'sine', SFX.level * 0.45));
  }

  /** One note: a quick rise and a fall to nothing; a sawtooth through a low-pass, so it's a soft horn, not a buzz. */
  note(hz, at, length, wave, level, bend = 0) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = wave;
    osc.frequency.setValueAtTime(hz, at);
    if (bend) osc.frequency.linearRampToValueAtTime(hz * 2 ** (bend / 12), at + length);
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, at);
    amp.gain.linearRampToValueAtTime(level, at + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, at + length);
    let out = osc;
    if (wave === 'sawtooth') {
      const soft = ctx.createBiquadFilter();
      soft.type = 'lowpass';
      soft.frequency.value = 1500;
      osc.connect(soft);
      out = soft;
    }
    out.connect(amp);
    amp.connect(ctx.destination);
    osc.start(at);
    osc.stop(at + length + 0.05);
  }
}
