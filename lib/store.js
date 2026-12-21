// The Store: every song the Mac has read, kept so a song is read once (yam, 2026-12-17: "k so i think we can read it
// once on my mac and we keep it on github, and then the next time we can lload it instantly from github. i dont want to
// fake it, lets build the app i can see on my phone."). The Mac reads a song (found on YouTube Music, pulled whole, its
// timed lyrics, the singer's Opening and the beat: server.mjs) and keeps the reading under web/store/ (store.mjs),
// pushed to GitHub, whose Pages serve the game to the phone (yam's pick, 2026-12-17: the public repo
// Yamsk/imperfect-pitch). The page takes a song from the Store first, on the Mac and on the phone alike, and asks the
// Reader (the Mac's server; from a phone, through its Tunnel) only for one not read yet: any playlist, artist or genre
// (yam, 2026-12-17: "i want full contorl of songs though not a bank of songs.. so a metal guy can put its own
// songs.."). With no Reader (the Mac off), the songs read are played. Never a song's audio or its lyrics' words: a
// Track, its lyrics' LRCLIB id (the page fetches the words from LRCLIB itself), the Opening's pitches and the beat.
//
//   store/index.json            { v, songs: { video: { id, title, artist, year } }, found: { key: video }, missed: { key: day } }
//   store/songs/<video>.json    { v, track, lyrics, originals: { '<from>-<to>': Original } }
//   store/catalogs/<name>.json  { v, key, songs, playlist, at }
//   store/reader.json           { url }: the Reader's public address (its Tunnel's)
//
// found = a catalog video whose song is another video (a music video's song on YouTube Music); missed = a catalog song
// that's no Track (no timed lyrics, not on YouTube Music…), so it isn't pulled again.

import { firstLine, openingLine, openingSpan } from './lrc.js';
import { PLAYLIST_ID } from './playlists.js';
import { guessKey, inYears, norm } from './tracks.js';
import { LRCLIB, askLrclib } from './lrclib.js';

export const STORE = 'store/'; // in the game's site: web/store on the Mac, the same path on GitHub Pages
export const V = 1; // the files' format
export const INDEX_FILE = `${STORE}index.json`;
export const READER_FILE = `${STORE}reader.json`;
export const FRESH_DAYS = 7; // a stored catalog older than this is asked for again while there's a Reader (playlists change)
export const MISS_DAYS = 30; // a song missed is tried again after this (LRCLIB gains timed lyrics)
export { LRCLIB }; // lrclib.js: every ask of LRCLIB's
/** Sent to the Reader from a phone: its Tunnel (ngrok's free one) shows a browser a page of its own first, without it. */
export const SKIP_WARNING = { 'ngrok-skip-browser-warning': '1' };

export const songFile = video => `${STORE}songs/${video}.json`;
export const catalogFile = key => `${STORE}catalogs/${hashOf(JSON.stringify(key))}.json`;

/** A catalog song's key in the Store's index: its kind and its video. */
export const songKey = song => `${song.kind}:${song.video}`;

/** An Opening's key in a stored song: its span (s), to the hundredth, as the page asks the Reader for its Original. */
export const spanKey = span => `${Number(span.start).toFixed(2)}-${Number(span.end).toFixed(2)}`;

/**
 * The span a line's Opening was read at, of a song's stored Originals (by span): the one it has now (`openingSpan`),
 * else one read before the Opening grew that starts on that line (2026-12-19, the 4 s rule: shorter), the longest;
 * null when neither is stored.
 */
export function storedSpan(lines, line, originals = {}) {
  const own = openingSpan(lines, line);
  if (originals[spanKey(own)]) return own;
  const start = Number(line.time).toFixed(2);
  const ends = Object.keys(originals).map(key => key.split('-')).filter(([s, e]) => s === start && Number(e) > line.time).map(([, e]) => Number(e));
  return ends.length ? { start: line.time, end: Math.max(...ends) } : null;
}

/**
 * The line a song's Guess sings (its timed lines): its Opening's (`openingLine`, at its Peak, `peak`), read by the
 * Reader when the Store hasn't its Original. With no Reader (`reader` false): that one when an Opening of it is
 * stored, with the span it was read at (`span`, `storedSpan`: the Guess sings as far as that), else the song's first
 * sung line when one of that is (a song read before the Peak, 2026-12-19: each was read at its first line), else null,
 * nothing it can sing here; null too with no sung line at all.
 */
export function lineFor(lines, { title = '', artist = '', peak = null, originals = {}, reader = true } = {}) {
  const line = openingLine(lines, { title, artist, peak });
  if (!line || reader) return line;
  for (const at of [line, firstLine(lines, { title, artist })]) {
    const span = at && storedSpan(lines, at, originals);
    if (span) return { ...at, span };
  }
  return null;
}

/** FNV-1a, 32 bits, in base 36: a catalog's file name (its key, any script, as a plain name). */
export function hashOf(text) {
  let h = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(text)) h = Math.imul(h ^ byte, 0x01000193) >>> 0;
  return h.toString(36).padStart(7, '0');
}

/**
 * A catalog's key, the same on the Mac and on the page: the Playlist's (its id, or the name typed, any case), an
 * artist's (the years and the genre aside, as its catalog is), else the years' and the genre's.
 */
export function catalogName({ playlist = '', yearFrom = '', yearTo = '', genre = '', artist = '' } = {}) {
  const asked = String(playlist ?? '').trim();
  if (asked) return ['playlist', PLAYLIST_ID.test(asked) ? asked : asked.toLowerCase()];
  const who = String(artist ?? '').trim().toLowerCase();
  if (who) return ['artist', who];
  return ['years', String(yearFrom ?? ''), String(yearTo ?? ''), String(genre ?? '').trim().toLowerCase()];
}

/** A stored catalog is this key's (its file name is a hash: two keys could share one). */
export const sameKey = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Whether a stored catalog was read in the last FRESH_DAYS (by its day, `at`). */
export function isFresh(at, now = Date.now()) {
  const t = Date.parse(at);
  return Number.isFinite(t) && now - t < FRESH_DAYS * 86_400_000;
}

/** Whether a catalog song was found to be no Track (its day in the index's `missed`), in the last MISS_DAYS. */
export function isMissed(index, song, now = Date.now()) {
  const t = Date.parse(index.missed[songKey(song)]);
  return Number.isFinite(t) && now - t < MISS_DAYS * 86_400_000;
}

/** The index as read (none, or a broken one: empty). */
export function tidyIndex(index) {
  const part = name => (index && typeof index[name] === 'object' && index[name] && !Array.isArray(index[name]) ? index[name] : {});
  return { v: V, songs: part('songs'), found: part('found'), missed: part('missed') };
}

/** An Original as the Store keeps it: its pitches to the cent (a Turn's notes are judged by tens of cents). */
export function trimOriginal(original) {
  return { ...original, pitches: (original.pitches ?? []).map(p => (p == null ? null : Math.round(p * 100) / 100)) };
}

/** The video a catalog song's Track was read from (its own, or the one `found` for it), or null. */
export function readVideo(song, index) {
  return index.found[songKey(song)] ?? (song.kind === 'song' ? song.video : null);
}

/** Whether a catalog song is read: its Track is in the Store. */
export const isRead = (song, index) => !!index.songs[readVideo(song, index)];

/**
 * The songs read as a catalog (the Mac off, and no catalog stored for the filters): the ones of the years and the
 * artist asked for, in the order they were read (a genre or a Playlist can't be told from a Track).
 */
export function readSongs(index, filters = {}) {
  const artist = norm(filters.artist);
  return Object.entries(index.songs)
    .filter(([, s]) => inYears(s.year, filters) && (!artist || norm(s.artist).includes(artist)))
    .map(([video, s]) => ({ kind: 'song', video, title: s.title, artist: s.artist, key: s.id ?? guessKey({ kind: 'song', title: s.title, artist: s.artist }) }));
}

/**
 * The page's side of the Store: a song from it first, else from the Reader.
 * @param {object} o
 * @param {typeof fetch} o.fetch
 * @param {Promise<string | null> | string | null} o.reader the Reader's address: '' = the page's own server (on the Mac),
 *   a Tunnel's https address (on the phone), null = none (the Mac off)
 * @param {(res: Response) => Promise<Error>} [o.failure] the Reader's failure as the page says it
 */
export class Store {
  constructor({ fetch, reader = null, failure = async res => new Error(`the Reader answered ${res.status}`), sleep = null }) {
    this.fetch = fetch;
    this.reader = Promise.resolve(reader);
    this.failure = failure;
    this.resting = false; // the Reader said it read its songs for today (429): asked no more this page
    this.misses = new Set(); // catalog songs found to be no Track while this page is open (songKey): never tried again
    this.words = new Map(); // LRCLIB id → its timed lyrics (a promise): each asked once a page (`lyrics`)
    this.lrclib = { fetch: (...a) => this.fetch(...a), held: { until: 0 }, ...(sleep ? { sleep } : {}) }; // lrclib.js
  }

  /** A Store file, or null when it isn't there. Checked with the site each time (a push changes them). */
  async file(path) {
    const res = await this.fetch(path, { cache: 'no-cache' });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`${path}: ${res.status}`);
    return res.json();
  }

  /** The Store's index, once a page (an empty one when it can't be read). */
  index() {
    return (this.indexed ??= this.file(INDEX_FILE).then(tidyIndex, () => tidyIndex(null)));
  }

  /** A catalog song that's no Track (no sung line in its lyrics): never tried again while this page is open. */
  miss(song) {
    this.misses.add(songKey(song));
  }

  /**
   * A test for the catalog songs known to be no Track: the index's misses and this page's own. A pick leaves them out
   * before its tries (yam, 2026-12-18: "also when doing artist "blonde redhead" and hits. i only got one song.": every
   * pick tried the same songs missed before it, its 8 tries all gone on them).
   */
  async missed() {
    const index = await this.index();
    return song => this.misses.has(songKey(song)) || isMissed(index, song);
  }

  /** The Reader, or null: none, or resting for the day. */
  async readerNow() {
    return this.resting ? null : this.reader;
  }

  /** A request to the Reader (null when there's none). A 429 = it rests for the day: null, and none asked after it. */
  async ask(path, init = {}) {
    const reader = await this.readerNow();
    if (reader == null) return null;
    const res = await this.fetch(`${reader}${path}`, reader ? { ...init, headers: { ...init.headers, ...SKIP_WARNING } } : init);
    if (res.status !== 429) return res;
    this.resting = true;
    return null;
  }

  /**
   * The filters' songs, best first: the stored catalog (a fresh one, or any with no Reader), else the Reader's (it
   * stores it), else, with no Reader, the songs read. With no Reader, only songs read. `offline` = no Reader;
   * `resting` = it said it has read its songs for today.
   * @param {{ playlist?: string, yearFrom?: string, yearTo?: string, genre?: string, artist?: string }} filters
   * @returns {Promise<{ songs: object[], playlist: object | null, offline: boolean, resting: boolean }>}
   */
  async catalog(filters) {
    const key = catalogName(filters);
    const [stored, index] = await Promise.all([this.file(catalogFile(key)).catch(() => null), this.index()]);
    const kept = stored && sameKey(stored.key, key) && Array.isArray(stored.songs) ? stored : null;
    if (kept && isFresh(kept.at) && (await this.readerNow()) != null) return this.#out(kept.songs, kept.playlist, index, false);
    const q = filters.playlist ? { playlist: filters.playlist } : { from: filters.yearFrom ?? '', to: filters.yearTo ?? '', genre: filters.genre ?? '', artist: filters.artist ?? '' };
    const res = await this.ask(`/api/catalog?${new URLSearchParams(q)}`);
    if (res) {
      if (!res.ok) throw await this.failure(res);
      const body = await res.json();
      return { songs: body.songs, playlist: body.playlist ?? null, offline: false, resting: false };
    }
    if (kept) {
      const out = this.#out(kept.songs, kept.playlist, index, true);
      if (out.songs.length) return out;
    }
    return { songs: readSongs(index, filters), playlist: null, offline: true, resting: this.resting };
  }

  /** A catalog's songs for the page: all of them with a Reader to read new ones, else the ones read. */
  #out(songs, playlist, index, offline) {
    return { songs: offline ? songs.filter(s => isRead(s, index)) : songs, playlist: playlist ?? null, offline, resting: offline && this.resting };
  }

  /**
   * A catalog song as a Track: from the Store (its lyrics' words from LRCLIB), else read by the Reader; null when it
   * can't be one (missed, or not read with no Reader to read it). Throws the Reader's failure (`failure`).
   * @returns {Promise<{ track: object, synced: string, originals: object, stored: boolean } | null>}
   */
  async track(song) {
    const index = await this.index();
    if (isMissed(index, song) || this.misses.has(songKey(song))) return null;
    const video = readVideo(song, index);
    if (video && index.songs[video]) {
      const kept = await this.stored(video);
      if (kept) return kept;
    }
    const q = { kind: song.kind, video: song.video, title: song.title, channel: song.channel ?? '', artist: song.artist ?? '' };
    const res = await this.ask(`/api/track?${new URLSearchParams(q)}`);
    if (!res) return null; // no Reader to read it: not a miss, it may be read later
    if (res.status === 404) {
      this.miss(song);
      return null;
    }
    if (!res.ok) throw await this.failure(res);
    const { track, synced, lyrics, originals } = await res.json();
    const words = synced ?? (lyrics != null ? await this.lyrics(lyrics) : null);
    if (!words) this.miss(song);
    return words ? { track, synced: words, originals: originals ?? {}, stored: false } : null;
  }

  /**
   * A song read before, by its video: its Track, its words (from LRCLIB by their id) and its Originals; null when the
   * Store hasn't got it (or its words are gone). Throws when LRCLIB can't be reached (`lyrics`). A Level's songs come so.
   * @returns {Promise<{ track: object, synced: string, originals: object, stored: true } | null>}
   */
  async stored(video) {
    const kept = await this.file(songFile(video)).catch(() => null);
    if (!kept?.track || kept.lyrics == null) return null;
    const synced = await this.lyrics(kept.lyrics);
    return synced ? { track: kept.track, synced, originals: kept.originals ?? {}, stored: true } : null;
  }

  /**
   * A song's timed lyrics from LRCLIB by their id (null: gone), asked once a page: every pick of a stored song asked
   * for its words again, the ones picked ahead and passed over too (yam, 2026-12-19, LRCLIB's 429 on the phone). A 429
   * is waited out (lrclib.js); throws when LRCLIB can't be reached or keeps saying too many, and that isn't kept.
   */
  lyrics(id) {
    if (!this.words.has(id)) {
      const asked = this.#wordsOf(id);
      this.words.set(id, asked);
      asked.catch(() => this.words.delete(id));
    }
    return this.words.get(id);
  }

  async #wordsOf(id) {
    const res = await askLrclib(`${LRCLIB}/get/${encodeURIComponent(id)}`, {}, this.lrclib);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`LRCLIB answered ${res.status}`);
    const body = await res.json();
    return typeof body.syncedLyrics === 'string' && body.syncedLyrics.trim() ? body.syncedLyrics : null;
  }
}

/**
 * The Reader's address for a page away from the Mac (GitHub Pages): the Store's reader.json, if it answers there
 * within `wait` ms; else null (the Mac off, or no Tunnel).
 */
export async function findReader({ fetch, wait = 5000 }) {
  try {
    const res = await fetch(READER_FILE, { cache: 'no-cache' });
    if (!res.ok) return null;
    const url = String((await res.json())?.url ?? '').replace(/\/+$/, '');
    if (!/^https:\/\/[\w.-]+$/.test(url)) return null;
    const hello = await fetch(`${url}/api/hello`, { headers: SKIP_WARNING, signal: AbortSignal.timeout(wait) });
    return hello.ok && (await hello.json())?.reader ? url : null;
  } catch {
    return null;
  }
}
