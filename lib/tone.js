// The game's own sounds, one at a time. Your note: the Lock's tonic as a held tone in the octave yam sang, to hold
// against the track by ear (yam, 2026-12-15: "add a button to play the note i sang (so i can play it while listening
// to the actual song to compare manually)"). A piano key held down (yam, 2026-12-15: "make the piano roll playable").
// The singer's line: the line the Reveal found, played alone as a tone that follows it (yam, 2026-12-15: "can we add a
// button to play only the melody?"), so yam can hear what the game heard. A soft triangle wave, faded in and out,
// quieter than the track. Your line: yam's Turn as the mic heard it (yam, 2026-12-16: "lets also record the user's
// line to compare with the singers line"), its loudest moment brought to PEAK.

const LEVEL = 0.2; // the tone's gain: under the track, still clear
const RISE = 0.05; // s: the fade in's time constant
const FALL = 0.08; // s: the fade out's
const LEAD = 0.05; // s between asking for the singer's line and its first sound
const PEAK = 0.7;  // Your line's loudest sample, whatever the mic's level (at most ×8)

export const midiToHz = midi => 440 * 2 ** ((midi - 69) / 12);

/** A recording (a Blob) as audio an AudioContext can play: { buffer, gain } (the gain brings its loudest sample to PEAK). */
export async function clipOf(ctx, blob) {
  const buffer = await ctx.decodeAudioData(await blob.arrayBuffer());
  let peak = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) for (const v of buffer.getChannelData(c)) peak = Math.max(peak, Math.abs(v));
  return { buffer, gain: peak > 0 ? Math.min(8, PEAK / peak) : 1 };
}

/**
 * The tonic in the octave nearest the middle of the singing (its weighted median, the singer's tuning taken out).
 * @param {{ tonic: number, tuning?: number }} key the Lock @param {{ midi: number, w: number }[]} frames the Singing
 * @returns {number} MIDI
 */
export function noteFor(key, frames) {
  const tuning = key.tuning ?? 0;
  const sorted = frames.map(f => ({ midi: f.midi - tuning, w: f.w })).sort((a, b) => a.midi - b.midi);
  const half = sorted.reduce((s, f) => s + f.w, 0) / 2;
  let middle = 60;
  for (let i = 0, sum = 0; i < sorted.length; i++) {
    sum += sorted[i].w;
    if (sum >= half) {
      middle = sorted[i].midi;
      break;
    }
  }
  return key.tonic + 12 * Math.round((middle - key.tonic) / 12);
}

/** One sound at a time: Your note or a piano key held, or the singer's line. `context` makes the AudioContext (inside a click, so it may sound). */
export class Tone {
  constructor(context = () => new AudioContext()) {
    this.context = context;
    this.ctx = null;
    this.voice = null; // { osc, amp, kind: 'note' | 'key' | 'line' | 'yours', t0, from, length }
  }

  /** Something sounds. */
  get sounding() {
    return !!this.voice;
  }

  /** Your note is held. */
  get on() {
    return this.voice?.kind === 'note';
  }

  /** The singer's line is playing. */
  get playing() {
    return this.voice?.kind === 'line';
  }

  /** Your line is playing. */
  get replaying() {
    return this.voice?.kind === 'yours';
  }

  /** A recording (a Blob) as audio this can play: { buffer, gain } (`clipOf`). */
  async decode(blob) {
    return clipOf((this.ctx ??= this.context()), blob);
  }

  /**
   * Plays a recording once (Your line), from `from` s into it.
   * @param {{ buffer: AudioBuffer, gain: number }} clip from `decode`
   * @returns {Promise<void>} settles once it's over or stopped
   */
  playClip({ buffer, gain }, from = 0) {
    this.stop();
    const ctx = (this.ctx ??= this.context());
    ctx.resume?.()?.catch?.(() => {});
    const osc = ctx.createBufferSource();
    osc.buffer = buffer;
    const amp = ctx.createGain();
    amp.gain.value = gain;
    osc.connect(amp).connect(ctx.destination);
    osc.start(ctx.currentTime + LEAD, Math.max(0, Math.min(from, buffer.duration)));
    const voice = { osc, amp, kind: 'yours' };
    this.voice = voice;
    return new Promise(resolve => {
      osc.onended = () => {
        if (this.voice === voice) this.voice = null;
        resolve();
      };
    });
  }

  /** A silent oscillator into a gain, whatever sounded before stopped. */
  #open() {
    this.stop();
    const ctx = (this.ctx ??= this.context());
    ctx.resume?.()?.catch?.(() => {});
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    const amp = ctx.createGain();
    amp.gain.value = 0;
    osc.connect(amp).connect(ctx.destination);
    return { ctx, osc, amp };
  }

  /** A tone held at midi until stopped: Your note (kind 'note') or a piano key held down ('key'). */
  start(midi, kind = 'note') {
    const { ctx, osc, amp } = this.#open();
    const t = ctx.currentTime;
    osc.frequency.value = midiToHz(midi);
    amp.gain.setTargetAtTime(LEVEL, t, RISE);
    osc.start(t);
    this.voice = { osc, amp, kind };
  }

  /**
   * Plays a line alone, once: the tone takes each point's pitch at its time, fades in where a stroke starts and out
   * where it ends.
   * @param {{ at: number, midi: number, cut: boolean }[]} points in order; `at` in s (the song's time), cut = a new stroke
   * @param {number} hop s a point lasts (the line's frame step)
   * @returns {Promise<void>} settles once it's over or stopped
   */
  play(points, hop) {
    if (!points.length) return Promise.resolve();
    const { ctx, osc, amp } = this.#open();
    const t0 = ctx.currentTime + LEAD;
    const from = points[0].at;
    const when = p => t0 + (p.at - from);
    points.forEach((p, i) => {
      osc.frequency.setValueAtTime(midiToHz(p.midi), when(p));
      if (i === 0 || p.cut) amp.gain.setTargetAtTime(LEVEL, when(p), RISE);
      const next = points[i + 1];
      if (!next || next.cut) amp.gain.setTargetAtTime(0, when(p) + hop, FALL);
    });
    const end = when(points.at(-1)) + hop;
    osc.start(t0);
    osc.stop(end + FALL * 8);
    const voice = { osc, amp, kind: 'line', t0, from, length: end - t0 };
    this.voice = voice;
    return new Promise(resolve => {
      osc.onended = () => {
        if (this.voice === voice) this.voice = null;
        resolve();
      };
    });
  }

  /** Where the singer's line is while it plays, in the song's time (s); null when it isn't playing. */
  lineTime() {
    const v = this.voice;
    if (v?.kind !== 'line') return null;
    return v.from + Math.min(v.length, Math.max(0, this.ctx.currentTime - v.t0));
  }

  /** Fades out what sounds; given a kind, only a sound of that kind (a piano key let go leaves Your note alone). */
  stop(kind) {
    if (!this.voice || (kind && this.voice.kind !== kind)) return;
    const { osc, amp } = this.voice;
    const t = this.ctx.currentTime;
    if (amp.gain.cancelAndHoldAtTime) amp.gain.cancelAndHoldAtTime(t);
    else amp.gain.cancelScheduledValues(t);
    amp.gain.setTargetAtTime(0, t, FALL);
    osc.frequency?.cancelScheduledValues?.(t); // the line's pitch steps still to come (a recording has none)
    osc.stop(t + FALL * 8); // the last stop asked for is the one that counts
    this.voice = null;
  }

  /** On when off (at midi), off when on. @returns {boolean} on */
  toggle(midi) {
    if (this.on) this.stop();
    else this.start(midi);
    return this.on;
  }
}
