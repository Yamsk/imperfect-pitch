// The game's own sounds, one at a time. Your note: the Lock's tonic as a held tone in the octave yam sang, to hold
// against the track by ear (yam, 2026-12-15: "add a button to play the note i sang (so i can play it while listening
// to the actual song to compare manually)"). A piano key held down (yam, 2026-12-15: "make the piano roll playable").
// The singer's line: the line the Reveal found, played alone as a tone that follows it (yam, 2026-12-15: "can we add a
// button to play only the melody?"), so yam can hear what the game heard. A soft triangle wave, faded in and out,
// quieter than the track. Your line: yam's Turn as the mic heard it (yam, 2026-12-16: "lets also record the user's
// line to compare with the singers line"), brought to a loudness (`levelClip`).

import { blocks, heardOf, integrated, limit, sungLevel } from './loudness.js';

const LEVEL = 0.2; // the tone's gain: under the track, still clear
const RISE = 0.05; // s: the fade in's time constant
const FALL = 0.08; // s: the fade out's
const LEAD = 0.05; // s between asking for the singer's line and its first sound

/**
 * Your line's loudness (LUFS where yam sang, heard from both sides: loudness.js). In a Duet it's the song's line as
 * YouTube plays it (the Original's `loudness`); with no song's to go by, `alone`: where yam's Duets sat (the median
 * of 177 stored Mac takes, 2026-12-18: -13.5). most = the most it's brought up (×): a take that's near silence stays
 * near silence.
 */
export const LINE = { alone: -14, most: 16 };

export const midiToHz = midi => 440 * 2 ** ((midi - 69) / 12);

/** A recording (a Blob) as audio an AudioContext can play: { buffer, gain: 1 }, as recorded (`levelClip` levels it). */
export async function clipOf(ctx, blob) {
  return { buffer: await ctx.decodeAudioData(await blob.arrayBuffer()), gain: 1 };
}

/**
 * Your line brought to `target` LUFS (yam, 2026-12-18: "it seems like something is off with the volume when duet.
 * like with some songs it works well and in some i only hear myself or some you only hear the original. not
 * balanced."): its level read where yam sang (`sung`: [from, to] s of the recording, the frames that heard a note),
 * else over all of it (BS.1770's); its gain there, at most LINE.most; its loudest moments limited so it never clips
 * (in its buffer). It was brought to a fixed loudest sample: a click left a voice 19 dB under the rest of yam's.
 * Sets the clip's gain and level (LUFS, as recorded; null: silence) and returns it.
 */
export function levelClip(clip, { target = LINE.alone, sung = [] } = {}) {
  const { buffer } = clip, rate = buffer.sampleRate;
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  const level = sungLevel(channels, rate, sung) ?? integrated(blocks(heardOf(channels), rate));
  clip.level = level;
  clip.gain = level == null ? 1 : Math.min(LINE.most, 10 ** ((target - level) / 20));
  limit(channels, rate, clip.gain);
  return clip;
}

/** Lining Your line's recording up against the Singing's frames (`takeLag`). */
export const TAKE = {
  lag: 0.07, // s the recording sits off its recorder's start on yam's Mac (68–77 ms over 177 stored Turns): where a Duet yam passed lays it
  range: 0.6, // s each way it's looked for
  coarse: 0.005, // s between the first looks, then every ms round the best
  r: 0.8, // the least correlation it's taken at (yam's Mac: 0.99 and over; under it, a take that's near silence)
  frames: 30, // the fewest frames it's read from
};

/**
 * Where Your line's recording sits against the Singing's frames (yam, 2026-12-17, on the iPhone: "the melody lines are
 * not in sync(duet) when it plays."): the recorder's own start (`started`) is off by its browser's amount, 68–77 ms on
 * yam's Mac (all 177 stored Turns) and -10 to -50 ms, take to take, in iPhone Safari (Xcode's simulator), so the Duet
 * laid Your line ~0.1 s sooner on the iPhone than on the Mac. Here the recording's loudness over the analyser's window
 * is lined up with the frames' (the mic read every frame, as the Line check reads it), by correlation. Returns `lag`
 * (s): the recording's second `t - started + lag` is what the frames heard at page time `t`; null when the two don't
 * line up clearly (under TAKE.r) or there's too little to read.
 * @param {Float32Array} samples Your line, decoded @param {number} rate its sample rate
 * @param {{ t: number, rms: number }[]} mic the frames: page time (s) and loudness @param {number} started the
 *   recorder's start on the page's clock (s) @param {number} [window] the analyser's window (s)
 */
export function takeLag(samples, rate, mic, started, window = 2048 / 48000) {
  const frames = mic.filter(f => Number.isFinite(f?.t) && Number.isFinite(f?.rms));
  if (frames.length < TAKE.frames || !(samples?.length > 0) || !Number.isFinite(started)) return null;
  const sums = new Float64Array(samples.length + 1);
  for (let i = 0; i < samples.length; i++) sums[i + 1] = sums[i] + samples[i] * samples[i];
  const size = Math.max(1, Math.round(window * rate));
  const loudness = end => {
    const b = Math.min(samples.length, Math.max(0, end)), a = Math.max(0, b - size);
    return Math.sqrt((sums[b] - sums[a]) / size);
  };
  const heard = frames.map(f => f.rms), mean = heard.reduce((a, b) => a + b, 0) / heard.length;
  const rec = new Float64Array(frames.length);
  const corr = lag => {
    let sum = 0;
    for (let i = 0; i < frames.length; i++) sum += (rec[i] = loudness(Math.round((frames[i].t - started + lag) * rate)));
    const m = sum / frames.length;
    let num = 0, da = 0, db = 0;
    for (let i = 0; i < frames.length; i++) {
      num += (heard[i] - mean) * (rec[i] - m);
      da += (heard[i] - mean) ** 2;
      db += (rec[i] - m) ** 2;
    }
    return da > 0 && db > 0 ? num / Math.sqrt(da * db) : -1;
  };
  let best = { r: -1, lag: 0 };
  for (let lag = -TAKE.range; lag <= TAKE.range + 1e-9; lag += TAKE.coarse) {
    const r = corr(lag);
    if (r > best.r) best = { r, lag };
  }
  const around = best.lag;
  for (let ms = -TAKE.coarse * 1000; ms <= TAKE.coarse * 1000; ms++) {
    const lag = around + ms / 1000, r = corr(lag);
    if (r > best.r) best = { r, lag };
  }
  return best.r >= TAKE.r ? Math.round(best.lag * 1000) / 1000 : null;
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

  /** A recording (a Blob) as audio this can play: { buffer, gain: 1 } (`clipOf`; `levelClip` levels it). */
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
