// Demo mode (?demo: built-in public-domain tracks + the mic; ?demo=synth: + a synthetic singer). Runs
// whole guesses without YouTube: a check that the game works, never content.

import { TWINKLE, GREENSLEEVES, BIRTHDAY, transpose } from './melodies.js';

const stamp = s => `[${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(2).padStart(5, '0')}]`;
const lrc = lines => lines.map(([s, text]) => `${stamp(s)} ${text}`).join('\n');

export const DEMO_TRACKS = [
  {
    title: 'Twinkle, Twinkle, Little Star', melody: transpose(TWINKLE, 2), bpm: 110,
    synced: lrc([[2.4, 'Twinkle, twinkle, little star'], [6.8, 'How I wonder what you are'], [11.2, 'Up above the world so high'], [15.6, 'Like a diamond in the sky']]),
  },
  {
    title: 'Greensleeves', melody: GREENSLEEVES, bpm: 120,
    synced: lrc([[3.1, 'Alas, my love, you do me wrong'], [8.9, 'To cast me off discourteously'], [14.6, 'For I have loved you well and long']]),
  },
  {
    title: 'Happy Birthday', melody: BIRTHDAY, bpm: 120,
    synced: lrc([[1.5, 'Happy birthday to you'], [4.5, 'Happy birthday to you'], [7.5, 'Happy birthday, dear friend'], [11, 'Happy birthday to you']]),
  },
].map(track => ({ ...track, artist: 'Demo', year: '', art: '', id: `demo|${track.title.toLowerCase()}` }));

/** A demo track's Original: its own melody from the first line, as the server's lookup returns one, its beat with it
 * (the tune starts on one). */
export function demoOriginal(track, from, hop = 0.016) {
  const beat = 60 / track.bpm;
  const pitches = [];
  for (const [midi, beats] of track.melody) {
    const frames = Math.round((beats * beat) / hop);
    for (let i = 0; i < frames; i++) pitches.push(i < frames * 0.9 ? midi : null);
  }
  return { source: { id: 'demo', title: track.title, duration: 0 }, from, hop, pitches, bpm: track.bpm, beat0: from };
}

/** A silent stand-in for the song's player (player.js): keeps time only. */
export class DemoPlayer {
  constructor() {
    this.pos = 0;
    this.at = null;
    this.clip = null; // the Duet's Your line: kept, silent like the song
  }

  connect() { return Promise.resolve(); }
  activate() {}
  wake() { return (this.ctx ??= new AudioContext()); } // to decode Your line for the Duet
  overlay(clip) { this.clip = clip; }
  setVolume() {} // the Volumes: nothing sounds to set them on
  async start(track, ms) { this.pos = ms; this.at = performance.now(); }
  async pause() { if (this.at != null) { this.pos += performance.now() - this.at; this.at = null; } }
  async resume() { if (this.at == null) this.at = performance.now(); }
  async toggle() { return this.at == null ? this.resume() : this.pause(); }
  async seek(ms) { this.pos = ms; if (this.at != null) this.at = performance.now(); }
  position() { return this.at == null ? this.pos : this.pos + performance.now() - this.at; }
  get playing() { return this.at != null; }
}
