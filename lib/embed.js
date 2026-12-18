// The song in YouTube's own player, the Embed (yam, 2026-12-16: "lets try the youtube embedded and if it works on the
// mac itll work on the iphone same right?"; the design talked through that day: one page for the Mac and the iPhone,
// the songs streamed by YouTube, nothing pulled to play them). It answers as player.js's Player does (load, start,
// pause, resume, seek, position, the overlay, setVolume), so a page can take either. What it lays over the song (the
// Duet's voice, the Embed test's clicks) plays on its own AudioContext, placed by the song's time as YouTube's player
// reports it. YouTube's player is passed in (the IFrame API's YT.Player, its events handed on to `changed` and
// `failed`), and so are the AudioContext, the clock and the timers, so Node tests it.
//
// Measured 2026-12-16 in a headless Chrome on yam's 123 stored songs: YouTube refuses the labels' songs to a page at an
// IP address (127.0.0.1: "This video is unavailable", error 150, every song tried; the very same songs play at
// localhost), so a page with the Embed is opened at a name (server.mjs serves the Embed test at localhost too). At
// localhost 118 of the 123 played; the other 5 (Sail to the Moon, Wish You Were Here, two of Tame Impala's, Hunnybee)
// stopped at error 5 after 19 s, twice, a black player: likely songs with DRM, which a headless Chrome can't play (a
// real browser's check: the Embed test's Check every song). A song played 0.5 s after it was asked (the median; 0.8 s
// for 9 in 10, 3.1 s at most), 31 ms past the second asked (3–65). Its time, read every frame, kept within 1.4 ms of a
// straight line (the median song's furthest; the IFrame API carries it on between the player's own reports), but on 2
// songs in 10 the first ~0.3 s of readings sat ~45 ms ahead before YouTube's player set it right: `tick` lays the
// overlay again when the song's time moves off where it was laid by more than EMBED.drift.
//
// An iPhone plays nothing in YouTube's player that a tap didn't start (yam, 2026-12-17, on the phone's game: "the play
// btn on youtube preview embed needs to be played which is not the intended. we need it to play automatically after the
// user recorded.. just like we do on mac."). Measured that day in Xcode's iPhone simulator (iOS 26.5 Safari, real taps
// through safaridriver): a play asked by the page alone is refused (YouTube says `onAutoplayBlocked`); one asked inside
// a tap on the page itself plays; and once one has, every play after it may be asked alone, the next songs' too (each
// cued into the same player). A muted one counts. So the page's Ready asks for the go-ahead (`allow`): YouTube's player
// started muted inside the tap and stopped as it starts, nothing of the song heard. Its time read every frame kept
// within 1.5 ms of a straight line there too.

import { DUET } from './player.js';

/** YouTube's player states (the IFrame API's `YT.PlayerState`). */
export const STATE = { unstarted: -1, ended: 0, playing: 1, paused: 2, buffering: 3, cued: 5 };

/** YouTube's errors for a song its owner won't have played in an embed (on this site, or any). */
export const REFUSED = [101, 150];

export const EMBED = {
  drift: 15, // ms the song's time may move off where the overlay was laid (YouTube's player setting its time right) before it's laid again
  near: 0.5, // s from the second asked a start may begin and count as there (a tap on YouTube's own player plays from where it was)
  allow: 8000, // ms the go-ahead waits for YouTube's player to start before it lets it be (stopped, its sound on)
  ad: 3, // s off the song's length that what YouTube's player plays is something else: an ad
  moved: 0.25, // s YouTube's clock runs while its player says unstarted: an ad playing (as it shows on a Mac)
};

const LEAD = 0.02; // s from laying a sound on our own clock to its first sample: a clean start
const GLIDE = 0.03; // s a Volume moved takes to settle (no click as it moves)

/**
 * Whether YouTube's player here plays the song at the device's own level, whatever setVolume asks: on an iPhone or an
 * iPad (measured in Xcode's iPhone simulator: setVolume(30), YouTube said 30, its video played on at 1). Told by the
 * device's name: an <audio>'s own level can't tell (iOS 26.5's Safari says back the level it's told). An iPad asking
 * for the desktop site says it's a Mac: told by its touch points. So no Song fader there (yam, 2026-12-18: "yes
 * hide."), and the Duet's dip does nothing.
 * @param {{ userAgent?: string, platform?: string, maxTouchPoints?: number }} nav the browser's `navigator`
 */
export function fixedLevel({ userAgent = '', platform = '', maxTouchPoints = 0 } = {}) {
  return /\b(iPhone|iPad|iPod)\b/.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1);
}

/**
 * The AudioContext time heard at page time `ms` (performance.now()), page time `now` being now: from the output's own
 * timestamp, so the speakers' delay is in it (Metronome.heard, the other way round).
 */
export function contextAt(ctx, ms, now) {
  const stamp = ctx.getOutputTimestamp?.();
  if (stamp?.performanceTime > 0) return stamp.contextTime + (ms - stamp.performanceTime) / 1000;
  return ctx.currentTime + (ms - now) / 1000 - (ctx.outputLatency || ctx.baseLatency || 0);
}

export class Embed {
  /**
   * @param {object} deps
   * @param {object} deps.player YouTube's player, ready (YT.Player): loadVideoById, cueVideoById, playVideo,
   *   pauseVideo, seekTo, getCurrentTime, getDuration, getPlayerState, setVolume, unMute
   * @param {() => AudioContext} [deps.context] makes the AudioContext our own sounds play on (woken inside a tap)
   * @param {() => number} [deps.now] the page's clock, ms (performance.now)
   * @param {(cb: () => void, ms: number) => unknown} [deps.later] setTimeout: the song's dip under Your line
   * @param {(id: unknown) => void} [deps.cancel] clearTimeout
   * @param {(what: 'allowed' | 'ad' | 'let go' | 'blocked') => void} [deps.tell] YouTube's word on the go-ahead and its
   *   plays: the go-ahead went through, the song stopped as it started, an ad or not before it ('allowed'); an ad plays
   *   first ('ad'); the go-ahead given up ('let go'); it won't play by itself here ('blocked': a tap on its own play
   *   button will)
   */
  constructor({ player, context = () => new AudioContext(), now = () => performance.now(), later = (cb, ms) => setTimeout(cb, ms), cancel = id => clearTimeout(id), tell = () => {} }) {
    Object.assign(this, { player, context, now, later, cancel, tell });
    this.ctx = null;
    this.video = null; // the video in YouTube's player
    this.state = null; // { offset }: s into the song where it is, or plays from (read off YouTube's player while it plays)
    this.on = false; // asked to play (a start, a resume, a tap on YouTube's own player), until a pause, the end or an error
    this.moving = false; // a start or a seek on its way: the song isn't at its new place yet
    this.asked = null; // the last start, until the song plays: { resolve, reject }
    this.clip = null; // a sound laid over the song: { buffer, gain, from, at, dip? }
    this.over = null; // what sounds of it now
    this.laid = null; // ms: the song's time less the page's as the overlay was laid (null: none laid)
    this.timers = []; // the song's dip under it, down and back up
    this.dipped = false;
    this.volumes = { song: 1, line: 1 }; // the Volumes (`setVolume`)
    this.line = null; // Your line's GainNode (its Volume)
    this.error = null; // YouTube's last error code
    this.allowing = null; // the go-ahead under way (`allow`): { at, from, length, ad }
  }

  /** Its AudioContext, made and woken on first use. */
  wake() {
    if (!this.ctx) {
      this.ctx = this.context();
      this.line = this.ctx.createGain();
      this.line.gain.value = this.volumes.line;
      this.line.connect(this.ctx.destination);
    }
    this.ctx.resume?.()?.catch?.(() => {});
    return this.ctx;
  }

  /** Call inside a tap: lets our own sounds play (browser autoplay rules). */
  activate() {
    this.wake();
  }

  connect() {
    return Promise.resolve();
  }

  /** The Track's video put in YouTube's player, cued: it shows, nothing of it plays. */
  load(track) {
    if (this.video !== track.video) {
      this.letGo();
      this.video = track.video;
      this.player.cueVideoById({ videoId: track.video });
      this.state = { offset: 0 };
      this.on = false;
    }
    return Promise.resolve();
  }

  /** One player: the next song loads when it's on (nothing to fetch ahead). */
  preload() {}

  /** Nothing pulled, nothing to let go. */
  release() {}

  /**
   * Plays the Track from ms. Resolves with where it plays from (ms) once YouTube's player plays it, or null when a
   * pause or another start came first; rejects (`code`: YouTube's error) when YouTube won't play it here. `ready`:
   * waited for first (the Duet's voice), so what it lays comes in with the song.
   */
  async start(track, ms, ready = null) {
    this.letGo();
    this.asked?.resolve(null);
    const asked = { sec: ms / 1000, jumped: false };
    const playing = new Promise((resolve, reject) => Object.assign(asked, { resolve, reject }));
    this.asked = asked;
    this.silence();
    this.state = { offset: ms / 1000 };
    this.on = true;
    this.moving = true;
    this.error = null;
    await Promise.resolve(ready).catch(() => {});
    if (this.asked !== asked) return playing; // stopped, or another start came first
    this.player.unMute?.();
    if (this.video !== track.video) {
      this.video = track.video;
      this.player.loadVideoById({ videoId: track.video, startSeconds: ms / 1000 });
    } else this.jump(ms / 1000);
    return playing;
  }

  /** YouTube's player to `sec`, playing from there: paused first, so it always says when it plays again (a seek
   * within what it has loaded, while it plays, says nothing). */
  jump(sec) {
    this.player.pauseVideo();
    this.player.seekTo(sec, true);
    this.player.playVideo();
  }

  /**
   * Call inside a tap (Ready's): the go-ahead. YouTube's player started muted and stopped as it starts, back where it
   * was with its sound on (`allowChanged`), so a phone lets it play by itself from then on: the song after the Turn, as
   * on a Mac. Nothing of the song is heard. An ad YouTube plays first is heard, never muted (`adFirst`), and the song
   * stopped as it comes in after it. False when there's nothing to start (playing already, or no song in).
   */
  allow() {
    if (this.on || this.allowing || !this.video || this.error != null) return false;
    this.allowing = { at: this.now(), from: this.player.getCurrentTime(), length: this.player.getDuration(), ad: false };
    this.player.mute();
    this.player.playVideo();
    return true;
  }

  /** The go-ahead's YouTube player changed state: the song stopped as it starts; an ad heard through. */
  allowChanged(state) {
    const allowing = this.allowing;
    if (state === STATE.playing) {
      if (this.isAd()) return this.adFirst();
      this.player.pauseVideo();
      this.player.seekTo(this.state?.offset ?? 0, true);
      this.player.unMute();
      this.allowing = null;
      this.tell('allowed');
    } else if (state === STATE.ended) this.letGo();
  }

  /** What YouTube's player plays isn't the song: its length is another's (an ad's). */
  isAd() {
    const length = this.allowing?.length, now = this.player.getDuration();
    return length > 0 && now > 0 && Math.abs(now - length) > EMBED.ad;
  }

  /** YouTube plays an ad first: heard (its sound back on), the page told; the song is stopped as it starts after it. */
  adFirst() {
    if (this.allowing.ad) return;
    this.allowing.ad = true;
    this.player.unMute();
    this.tell('ad');
  }

  /** A go-ahead under way given up (a new song, a start, a pause, or it never started): stopped, its sound on. */
  letGo() {
    if (!this.allowing) return;
    this.allowing = null;
    this.player.pauseVideo();
    this.player.unMute();
    this.tell('let go');
  }

  /**
   * YouTube's player won't play by itself here (its onAutoplayBlocked): a go-ahead under way is let go; a start waits for
   * a tap on YouTube's own play button (`changed`), the page told.
   */
  blocked() {
    if (this.allowing) {
      this.allowing = null;
      this.player.unMute();
    }
    this.tell('blocked');
  }

  /** YouTube's player changed state (its onStateChange): ours, or a tap on its own controls. */
  changed(state) {
    if (this.allowing) return this.allowChanged(state);
    if (state === STATE.playing) {
      this.on = true; // a tap on YouTube's own player plays it too (a phone may want its first play from one)
      const asked = this.asked;
      if (asked && !asked.jumped && Math.abs(this.player.getCurrentTime() - asked.sec) > EMBED.near) {
        asked.jumped = true; // played from where it was (that tap): once to the second asked
        this.moving = true;
        this.jump(asked.sec);
        return;
      }
      this.moving = false;
      this.asked = null;
      asked?.resolve(this.position());
      this.sync();
    } else if (state === STATE.buffering) {
      this.silence(); // laid again as it plays on
    } else if ((state === STATE.paused && !this.moving) || state === STATE.ended) { // a pause on the way to a new place isn't one
      this.on = false;
      this.moving = false;
      this.silence();
      this.state = { offset: state === STATE.ended ? this.player.getDuration() : this.player.getCurrentTime() };
    }
  }

  /** YouTube's player won't play the song (its onError): `REFUSED` when its owner won't have it embedded. */
  failed(code) {
    if (this.allowing) {
      this.allowing = null;
      this.player.unMute();
      this.tell('let go');
    }
    this.error = code;
    this.on = false;
    this.moving = false;
    this.silence();
    const asked = this.asked;
    this.asked = null;
    asked?.reject(Object.assign(new Error(`YouTube's player won't play it (error ${code})`), { code }));
  }

  /**
   * A sound laid over the song, in step with it wherever it plays from (as player.js's overlay): the clip's `from` s
   * sound at song time `at` s; pause, resume and seek keep it there; the song goes down under it (its Volume: none on
   * a phone that sets its own), unless `dip` is false. null: the song alone again (it plays on).
   * @param {{ buffer: AudioBuffer, gain: number, from: number, at: number, dip?: boolean } | null} clip
   */
  overlay(clip) {
    this.clip = clip;
    this.wake();
    this.sync();
  }

  /** The overlay, sounding in step with the song as it plays now: placed by the song's time as YouTube reports it. */
  sync() {
    this.silence();
    const clip = this.clip;
    if (!clip || !this.on || this.moving || this.player.getPlayerState() !== STATE.playing) return;
    const ctx = this.wake();
    const now = this.now(), song = this.player.getCurrentTime();
    this.laid = song * 1000 - now;
    const due = now + (clip.at - song) * 1000; // page time the clip's `from` is heard
    const when = Math.max(due, now + LEAD * 1000); // page time it comes in (now, if it's in)
    const offset = clip.from + (when - due) / 1000; // the clip's second heard then
    if (offset >= clip.buffer.duration) return;
    const over = ctx.createBufferSource();
    over.buffer = clip.buffer;
    const amp = ctx.createGain();
    amp.gain.value = clip.gain;
    over.connect(amp);
    amp.connect(this.line);
    over.start(contextAt(ctx, when, now), offset);
    over.onended = () => { if (this.over === over) this.over = null; };
    this.over = over;
    if (clip.dip !== false) this.dip(when - now, (clip.buffer.duration - offset) * 1000);
  }

  /**
   * Every frame while it plays: the overlay laid again when the song's time has moved off where it was laid by more
   * than EMBED.drift (YouTube's player setting its time right just after it starts, or a stall it didn't report).
   */
  tick() {
    if (this.allowing) return this.allowTick();
    if (this.laid == null || !this.on || this.moving || this.player.getPlayerState() !== STATE.playing) return;
    if (Math.abs(this.player.getCurrentTime() * 1000 - this.now() - this.laid) > EMBED.drift) this.sync();
  }

  /** The go-ahead, every frame: YouTube's clock running while its player says unstarted is an ad playing (as on a
   * Mac); nothing started in EMBED.allow, it's let be. */
  allowTick() {
    const allowing = this.allowing;
    if (allowing.ad) return;
    if (this.player.getPlayerState() === STATE.unstarted && Math.abs(this.player.getCurrentTime() - allowing.from) > EMBED.moved) return this.adFirst();
    if (this.now() - allowing.at > EMBED.allow) this.letGo();
  }

  /** The song down while Your line sounds (from `inMs` for `forMs`): to DUET.song with Your line's Volume full, less
   * with it lower, not at all with it off. YouTube's player has one level, set by steps (no ramp). */
  dip(inMs, forMs) {
    if (this.volumes.line <= 0) return;
    this.timers.push(this.later(() => { this.dipped = true; this.level(); }, Math.max(0, inMs)));
    this.timers.push(this.later(() => { this.dipped = false; this.level(); }, Math.max(0, inMs + forMs)));
  }

  /** The song's level on YouTube's player (0..100): its Volume, dipped under Your line. */
  level() {
    const low = 1 - (1 - DUET.song) * this.volumes.line;
    this.player.setVolume(Math.round(100 * this.volumes.song * (this.dipped ? low : 1)));
  }

  /**
   * The Volumes: the song's (YouTube's player; a phone may keep its own) and Your line's, 0..1 each.
   * @param {{ song?: number, line?: number }} volumes
   */
  setVolume({ song = this.volumes.song, line = this.volumes.line } = {}) {
    this.volumes = { song, line };
    this.level();
    if (this.ctx) this.line.gain.setTargetAtTime(line, this.ctx.currentTime, GLIDE);
  }

  /** The overlay silenced (the clip stays laid), the song at its own level again. */
  silence() {
    this.laid = null;
    for (const id of this.timers) this.cancel(id);
    this.timers = [];
    if (this.dipped) {
      this.dipped = false;
      this.level();
    }
    const over = this.over;
    this.over = null;
    if (!over) return;
    over.onended = null;
    try {
      over.stop();
    } catch { /* never started */ }
  }

  /** The song time now (ms): YouTube's own, read while it plays (or holds, buffering); where it's put otherwise. */
  position() {
    if (!this.state) return 0;
    const live = this.player.getPlayerState();
    if (!this.on || this.moving || (live !== STATE.playing && live !== STATE.buffering)) return this.state.offset * 1000;
    return Math.max(0, this.player.getCurrentTime()) * 1000;
  }

  get playing() {
    return this.on;
  }

  /** Pauses where it is (a start still on its way won't play). */
  async pause() {
    this.letGo();
    const asked = this.asked;
    this.asked = null;
    asked?.resolve(null);
    if (!this.state) return;
    const sec = this.position() / 1000;
    this.on = false;
    this.moving = false;
    this.silence();
    this.player.pauseVideo();
    this.state = { offset: sec };
  }

  async resume() {
    if (this.on || !this.state || !this.video) return;
    this.on = true;
    this.moving = true;
    this.jump(this.state.offset);
  }

  async toggle() {
    return this.playing ? this.pause() : this.resume();
  }

  /** To ms: playing on from there, or paused there, YouTube's own player put there too (still paused), so its bar shows
   * where Play goes on from (Stop: the start point). A cued or ended one is left be: a seek there would play it. */
  async seek(ms) {
    if (!this.state) return;
    this.state = { offset: ms / 1000 };
    if (!this.on) {
      if (this.player.getPlayerState() === STATE.paused) this.player.seekTo(ms / 1000, true);
      return;
    }
    this.moving = true;
    this.silence();
    this.jump(ms / 1000);
  }
}
