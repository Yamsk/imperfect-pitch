// The song, played in the page (yam, 2026-12-16: "maybe we ditch spotify and only use yt?", then "go"): the Track's
// audio as the server pulled it from YouTube Music, fetched and decoded once, played on the player's own AudioContext.
// Its position is the song time heard now (the speakers' delay in it, from the output's own timestamp), which the
// lyric, the Reveal and the Line check follow. Nothing of a Track plays before Play (yam, 2026-12-15: "it should only
// state the song. i should then GUESS myself. rn its playing it right away."): loading only fetches and decodes, and
// the next Track's audio is fetched and decoded ahead while this one goes (yam, 2026-12-16: "also buffer the next song while the current isgoing."), so Play on the next Guess
// starts at once. Its
// AudioContext, the fetch and the clock are passed in, so Node tests it.

export const VOLUME = 0.9;
// the song's level under Your line in a Duet (× VOLUME), so the voice over it carries; ramp = s it takes to go down or
// back up. Only while the voice sounds: the Duet plays with every Play (yam, 2026-12-16: "lets automatically play the duet once the song plays."),
// and the rest of the song stays as loud as ever.
export const DUET = { song: 0.5, ramp: 0.12 };
const LEAD = 0.02; // s from asking to play to the first sample: a clean start
const GLIDE = 0.03; // s a Volume moved takes to settle (no click as it moves)

export class Player {
  /**
   * @param {object} [deps]
   * @param {() => AudioContext} [deps.context] makes the AudioContext (woken inside a click, so it may sound)
   * @param {(url: string) => Promise<Response>} [deps.fetch]
   * @param {() => number} [deps.now] the page's clock, ms (performance.now)
   */
  constructor({ context = () => new AudioContext(), fetch = (...a) => globalThis.fetch(...a), now = () => performance.now() } = {}) {
    Object.assign(this, { context, fetch, now });
    this.ctx = null;
    this.out = null;
    this.loaded = null; // { video, buffer: Promise<AudioBuffer> }: the Track on screen's audio
    this.next = null; // the same, for the next Track's, loaded ahead (`preload`)
    this.buffer = null; // the audio playing (or paused)
    this.source = null; // what sounds now
    this.state = null; // { offset (s into the song), at (its context time when that's heard; null: not playing) }
    this.asked = null; // the last start(): an older one still loading never plays
    this.clip = null; // a sound laid over the song (the Duet): { buffer, gain, from, at }
    this.over = null; // what sounds of it now
    this.ducked = null; // { from, to }: the song's dip under it (`duck`)
    this.volumes = { song: 1, line: 1 }; // the Volumes (`setVolume`)
    this.levels = null; // { song, line }: the GainNodes they're set on
  }

  /** Its AudioContext, made and woken on first use. */
  wake() {
    if (!this.ctx) {
      const ctx = (this.ctx = this.context());
      const level = v => {
        const node = ctx.createGain();
        node.gain.value = v;
        node.connect(ctx.destination);
        return node;
      };
      this.levels = { song: level(this.volumes.song), line: level(this.volumes.line) };
      this.out = ctx.createGain(); // the song's own level, and its dip under Your line
      this.out.gain.value = VOLUME;
      this.out.connect(this.levels.song);
    }
    this.ctx.resume?.()?.catch?.(() => {});
    return this.ctx;
  }

  /** Call inside a click: lets the player make sound (browser autoplay rules). */
  activate() {
    this.wake();
  }

  connect() {
    return Promise.resolve();
  }

  /**
   * The Track's audio, fetched and decoded once (or taken ready from `preload`); the last Track's is let go. Plays
   * nothing.
   */
  load(track) {
    if (this.loaded?.video !== track.video) {
      if (this.next?.video === track.video) [this.loaded, this.next] = [this.next, null];
      else this.loaded = this.audio(track);
    }
    return this.loaded.buffer;
  }

  /**
   * The next Track's audio, fetched and decoded ahead, once the Track on screen's is in (yam, 2026-12-16: "also buffer the next song while the current isgoing."): `load` then finds it ready. One ahead (a song decoded is ~90 MB): another ahead
   * is let go.
   */
  preload(track) {
    if (this.loaded?.video === track.video || this.next?.video === track.video) return;
    this.next = this.audio(track, this.loaded?.buffer);
  }

  /** A Track's audio, fetched and decoded after `after` settles; failed, it's let go (fetched again next time). */
  audio(track, after = null) {
    const ctx = this.wake();
    const buffer = Promise.resolve(after)
      .catch(() => {})
      .then(() => this.fetch(`/api/audio?video=${encodeURIComponent(track.video)}`))
      .then(res => {
        if (!res.ok) throw new Error(`Couldn't load the song (the server said ${res.status})`);
        return res.arrayBuffer();
      })
      .then(bytes => ctx.decodeAudioData(bytes));
    const entry = { video: track.video, buffer };
    buffer.catch(() => {
      if (this.loaded === entry) this.loaded = null;
      if (this.next === entry) this.next = null;
    });
    return entry;
  }

  /** The Track's audio let go, unless it's playing; one loaded ahead too. */
  release(track) {
    if (this.loaded?.video === track.video && !this.source) this.loaded = null;
    if (this.next?.video === track.video) this.next = null;
  }

  /**
   * Plays the Track from ms; its position reads ms until the song's in and heard. `ready`: the song waits for it too, so
   * what it lays meanwhile (the Duet's voice) starts with the song, scheduled together, as when laid before a seek.
   */
  async start(track, ms, ready = null) {
    const asked = (this.asked = {});
    this.halt();
    this.buffer = null; // the last Track's audio never plays in this one's place
    this.state = { offset: ms / 1000, at: null };
    const [buffer] = await Promise.all([this.load(track), ready]);
    if (this.asked !== asked) return; // stopped, or another start came first
    this.buffer = buffer;
    this.from(ms / 1000);
  }

  /** Sounds the audio from sec on. */
  from(sec) {
    this.halt();
    const ctx = this.wake();
    const source = ctx.createBufferSource();
    source.buffer = this.buffer;
    source.connect(this.out);
    const at = ctx.currentTime + LEAD;
    const offset = Math.max(0, Math.min(sec, this.buffer.duration));
    source.start(at, offset);
    source.onended = () => {
      if (this.source !== source) return;
      this.source = null;
      this.state = { offset: this.buffer.duration, at: null }; // played to the end
    };
    this.source = source;
    this.state = { offset, at };
    this.sync();
  }

  /**
   * A sound laid over the song, in step with it wherever it plays from: the Duet, Your line over the song (yam,
   * 2026-12-16: "lets add a button(after score is alrewady known) to play both the song and the line from the user.
   * synced."). The clip's `from` s sound at song time `at` s; pause, resume and seek keep it there, and the song goes
   * down to DUET.song while it sounds (`duck`). null: the song alone again (it plays on).
   * @param {{ buffer: AudioBuffer, gain: number, from: number, at: number } | null} clip
   */
  overlay(clip) {
    this.clip = clip;
    this.wake();
    this.sync();
  }

  /** The overlay, sounding in step with the song as it plays now (from where the song is, on the song's clock). */
  sync() {
    this.silence();
    const clip = this.clip, s = this.state;
    if (!clip || !this.source || s?.at == null) return;
    const ctx = this.ctx;
    const when = Math.max(ctx.currentTime + LEAD, s.at + (clip.at - s.offset)); // when it comes in (now, if it's in)
    const offset = clip.from + s.offset + (when - s.at) - clip.at; // the clip's second heard then
    if (offset >= clip.buffer.duration) return;
    const over = ctx.createBufferSource();
    over.buffer = clip.buffer;
    const amp = ctx.createGain();
    amp.gain.value = clip.gain;
    over.connect(amp);
    amp.connect(this.levels.line);
    over.start(when, offset);
    over.onended = () => { if (this.over === over) this.over = null; };
    this.over = over;
    this.duck(when, when + clip.buffer.duration - offset);
  }

  /**
   * The song down from `from` to `to` (its clock: while Your line sounds), and back up, each in DUET.ramp s: to
   * DUET.song with Your line's Volume full, less with it lower, not at all with it off (nothing to make room for).
   * Again while it's down (Your line's Volume moved): from where it is.
   */
  duck(from, to) {
    const g = this.out.gain, now = this.ctx.currentTime, low = VOLUME * (1 - (1 - DUET.song) * this.volumes.line);
    const down = Math.max(now, from - DUET.ramp), up = Math.max(down + DUET.ramp, to);
    if (this.ducked && down === now && g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(now);
    else {
      g.cancelScheduledValues(0);
      g.setValueAtTime(VOLUME, down);
    }
    g.linearRampToValueAtTime(low, down + DUET.ramp);
    g.setValueAtTime(low, up);
    g.linearRampToValueAtTime(VOLUME, up + DUET.ramp);
    this.ducked = { from, to };
  }

  /**
   * The Volumes (yam, 2026-12-16: "also add volumes for when the song is playing(2, original and user)"): the song's and Your line's (the Duet's voice), 0..1 each, × the level each plays at.
   * Moved as they play, they glide there; Your line's moved while it sounds, the song's dip under it follows.
   * @param {{ song?: number, line?: number }} volumes
   */
  setVolume({ song = this.volumes.song, line = this.volumes.line } = {}) {
    this.volumes = { song, line };
    if (!this.ctx) return; // set as the player wakes
    const now = this.ctx.currentTime;
    this.levels.song.gain.setTargetAtTime(song, now, GLIDE);
    this.levels.line.gain.setTargetAtTime(line, now, GLIDE);
    if (this.over && this.ducked && now < this.ducked.to) this.duck(this.ducked.from, this.ducked.to);
  }

  /** The overlay silenced (the clip stays laid), the song at its own level again. */
  silence() {
    this.ducked = null;
    if (this.out) {
      this.out.gain.cancelScheduledValues(0);
      this.out.gain.value = VOLUME;
    }
    const over = this.over;
    this.over = null;
    if (!over) return;
    over.onended = null;
    try {
      over.stop();
    } catch { /* never started */ }
  }

  /** Silences what sounds (the state stays as it was). */
  halt() {
    this.silence();
    const source = this.source;
    if (!source) return;
    this.source = null;
    source.onended = null;
    try {
      source.stop();
    } catch { /* never started */ }
  }

  /** The context time heard now: from the output's own timestamp, so the speakers' delay is in it. */
  heard() {
    const ctx = this.ctx;
    const stamp = ctx.getOutputTimestamp?.();
    if (stamp?.performanceTime > 0) return stamp.contextTime + (this.now() - stamp.performanceTime) / 1000;
    return ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0);
  }

  /** The song time heard now (ms). */
  position() {
    const s = this.state;
    if (!s) return 0;
    if (s.at == null) return s.offset * 1000;
    return Math.max(s.offset, Math.min(s.offset + this.heard() - s.at, this.buffer.duration)) * 1000;
  }

  get playing() {
    return !!this.source;
  }

  /** Pauses where it is heard (a start still loading won't play). */
  async pause() {
    this.asked = null;
    if (!this.source) return;
    const sec = this.position() / 1000;
    this.halt();
    this.state = { offset: sec, at: null };
  }

  async resume() {
    if (this.source || !this.buffer || !this.state) return;
    this.from(this.state.offset);
  }

  async toggle() {
    return this.playing ? this.pause() : this.resume();
  }

  /** To ms: playing on from there, or paused there. */
  async seek(ms) {
    if (this.source) this.from(ms / 1000);
    else if (this.state) this.state = { offset: ms / 1000, at: null };
  }
}
