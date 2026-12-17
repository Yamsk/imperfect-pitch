// The click for Whole line (yam, 2026-12-16: "also while the user records we should give the tempo... we need to do a
// count in with the riht tempo. then while we record also play the metronome."): a short tick of noise, no pitch, so
// it gives nothing of the key away, scheduled ahead on its own AudioContext. The count-in ticks louder than the ticks
// under yam's line, so they lead in and then keep time without covering the voice. Its AudioContext is passed in, so
// Node tests it.

export const TICK = {
  length: 0.03, // s of noise a tick
  band: 2500,   // Hz: a woody tick, nowhere near a sung note's pitch
  q: 0.9,       // a wide band: noise, not a tone
  count: 0.55,  // level of a count-in tick
  on: 0.3,      // level of a tick under the line
  down: 1.35,   // × the level on a bar's 1 (a DAW's accented click; yam, 2026-12-16: "just make it like when in ableton
  bright: 4200, // you add a countdown to the rec button."), its band higher: brighter, still noise
};

/** A tick's noise, fading out (the same every time: a seeded generator). */
export function tickNoise(rate) {
  const n = Math.round(rate * TICK.length);
  const out = new Float32Array(n);
  let seed = 12345;
  for (let i = 0; i < n; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    out[i] = ((seed / 2 ** 32) * 2 - 1) * Math.exp(-i / (n / 5));
  }
  return out;
}

/**
 * Ticks made into one sound, to lay over a song whose time another player keeps (the Embed's overlay: YouTube's player
 * says where the song is, not our clock): each at its song time from `from`, at the level `play` gives it (a plain
 * tick: a sound made ahead has no band filter).
 * @param {{ createBuffer: Function, sampleRate: number }} ctx
 * @param {{ at: number, loud: boolean, down?: boolean }[]} ticks at = song time (s)
 * @param {number} from the song time of the sound's first sample @param {number} to of its last
 */
export function renderTicks(ctx, ticks, from, to) {
  const rate = ctx.sampleRate, length = Math.max(1, Math.ceil((to - from) * rate));
  const buffer = ctx.createBuffer(1, length, rate);
  const data = buffer.getChannelData(0), tick = tickNoise(rate);
  for (const { at, loud, down } of ticks) {
    const first = Math.round((at - from) * rate), gain = (loud ? TICK.count : TICK.on) * (down ? TICK.down : 1);
    for (let i = Math.max(0, -first); i < tick.length && first + i < length; i++) data[first + i] += tick[i] * gain;
  }
  return buffer;
}

export class Metronome {
  /** @param {() => AudioContext} [context] makes the AudioContext (first used inside a click, so it may sound) */
  constructor(context = () => new AudioContext()) {
    this.context = context;
    this.ctx = null;
    this.noise = null;
    this.ticks = []; // the sources still to sound
  }

  /** Its AudioContext, made and woken on first use. */
  wake() {
    const ctx = (this.ctx ??= this.context());
    ctx.resume?.()?.catch?.(() => {});
    return ctx;
  }

  /** Its clock now (s). */
  now() {
    return this.wake().currentTime;
  }

  /**
   * When a moment on its clock is heard, on the page's clock (performance.now(), ms), as the Singing's frames are
   * stamped: from the output's own timestamp, so the speakers' delay is in it.
   */
  heard(at) {
    const ctx = this.wake();
    const stamp = ctx.getOutputTimestamp?.();
    if (stamp?.performanceTime > 0) return stamp.performanceTime + (at - stamp.contextTime) * 1000;
    return performance.now() + (at - ctx.currentTime + (ctx.outputLatency || ctx.baseLatency || 0)) * 1000;
  }

  /**
   * Ticks at these moments on its clock, in place of any still to sound.
   * @param {{ at: number, loud: boolean, down?: boolean }[]} ticks loud = a count-in tick; down = a bar's 1 (accented)
   */
  play(ticks) {
    this.stop();
    const ctx = this.wake();
    if (!this.noise) {
      const data = tickNoise(ctx.sampleRate);
      this.noise = ctx.createBuffer(1, data.length, ctx.sampleRate);
      this.noise.getChannelData(0).set(data);
    }
    for (const { at, loud, down } of ticks) {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = down ? TICK.bright : TICK.band;
      band.Q.value = TICK.q;
      const amp = ctx.createGain();
      amp.gain.value = (loud ? TICK.count : TICK.on) * (down ? TICK.down : 1);
      src.connect(band).connect(amp).connect(ctx.destination);
      src.start(at);
      this.ticks.push(src);
    }
  }

  /** Silences the ticks still to sound. */
  stop() {
    for (const src of this.ticks) {
      try {
        src.stop();
      } catch { /* already over */ }
    }
    this.ticks = [];
  }
}
