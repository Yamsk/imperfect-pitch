// Which songs a Guess can use, all from YouTube Music (yam, 2026-12-16: "maybe we ditch spotify and only use yt?",
// then "go"): its own playlists for the years and the genre (a decade's hits, its rock…), ranked by how often their
// videos were watched; an artist's songs from its song search, in its order. What counts as the song itself (not a
// live recording, remix or karaoke version), and how a video's title names its song. Pure: the server (youtube.mjs)
// and the page (app.js) share it, and Node tests it.

export const FIRST_DECADE = 1960; // no years: every decade from the 60s to now

/**
 * The Pools: three bands of a catalog, most watched first (the songs' videos' views), apart from each other (yam,
 * 2026-12-16: "also the "hits" def doesnt work. why not just look at the most popular songs? and then list them from most
 * to least. and then use that for our 3 categories?": each Pool had reached from the top, so Known and Deep cuts were
 * mostly Hits too). Each ends where its value says: across years or a genre, at that share of the songs; an artist's,
 * at that many (their playlists' songs by views, then the rest of their songs: youtube.mjs `artistSongs`). A band
 * shorter than its least (LEAST songs; an artist's, ARTIST_LEAST) takes in its neighbours, so a small catalog still has
 * each Pool.
 */
export const POOLS = {
  wide: { hits: 1 / 3, known: 2 / 3, deep: 1 },
  artist: { hits: 20, known: 50, deep: 100 },
};
export const LEAST = 30;
export const ARTIST_LEAST = 10;
export const TRIES = 8; // songs tried for one Guess before giving up

/** The filters' Pool's band of a catalog (best first): songs from..to-1. No Pool = Known. */
export function poolRange(count, { pool, artist } = {}) {
  const wide = !String(artist ?? '').trim();
  const ends = wide ? POOLS.wide : POOLS.artist;
  const bands = Object.keys(ends);
  const band = bands.includes(pool) ? pool : 'known';
  const end = b => Math.min(count, wide ? Math.round(count * ends[b]) : ends[b]);
  const i = bands.indexOf(band), least = wide ? LEAST : ARTIST_LEAST;
  let from = i ? end(bands[i - 1]) : 0, to = band === bands.at(-1) ? count : end(band);
  if (to - from < least) {
    to = Math.min(count, from + least);
    from = Math.max(0, to - least);
  }
  return { from, to };
}

const toYear = v => {
  const n = Number(String(v ?? '').trim());
  return Number.isInteger(n) && n >= 1900 && n <= 2100 ? n : null;
};

/**
 * The decades the years reach, whole (YouTube Music's playlists come by decade: 1995–2005 reads the 90s and the
 * 00s). One end alone runs to FIRST_DECADE or this year; no years = every decade from FIRST_DECADE.
 */
export function decadesOf({ yearFrom, yearTo } = {}, thisYear = new Date().getFullYear()) {
  let lo = toYear(yearFrom) ?? FIRST_DECADE, hi = toYear(yearTo) ?? thisYear;
  if (lo > hi) [lo, hi] = [hi, lo];
  const out = [];
  for (let d = Math.floor(lo / 10) * 10; d <= hi; d += 10) out.push(d);
  return out;
}

/** A decade as YouTube Music names it in its playlists: 90s, 2000s. */
export const decadeName = d => (d >= 2000 ? `${d}s` : `${String(d).slice(2)}s`);

/**
 * The decades a title names: "'80s", "80's", "1980s", "00s", or a year ("Hits 1985"). The 30s to the 90s are the
 * 1900s; the 00s, 10s and 20s the 2000s.
 */
export function decadesIn(text) {
  const out = new Set();
  const s = String(text ?? '');
  for (const [, century, d] of s.matchAll(/(?<!\d)(19|20)?(\d)0['’]?s(?![a-z])/gi)) out.add(Number(`${century ?? (d >= '3' ? '19' : '20')}${d}0`));
  for (const [, century, d] of s.matchAll(/(?<!\d)(19|20)(\d)\d(?!\d)/g)) out.add(Number(`${century}${d}0`));
  return out;
}

/**
 * Whether a Track's year sits in the decades the years reach: a decade's playlists hold a song from another one now
 * and then (*NSYNC's 2000 single in a 90s list). Always, with an artist, no years set or no year known.
 */
export function inYears(year, filters = {}, thisYear) {
  const y = toYear(year);
  if (y == null || String(filters.artist ?? '').trim() || (toYear(filters.yearFrom) == null && toYear(filters.yearTo) == null)) return true;
  return decadesOf(filters, thisYear).includes(Math.floor(y / 10) * 10);
}

/**
 * Whether a playlist's title names the genre asked for: its words in order, as words, in any case or punctuation (run
 * together too, "hiphop"; or plural). YouTube Music's playlist search is loose: for "2010s classic rock" it gave
 * "Hip-Hop Classics", "Iconic Punjabi Hits" and "Modern Rock Hits", and, ranked by views, their biggest songs came
 * first (yam, 2026-12-16: "ok before that, we need to fix genres.. classic rock cannot put justing bieber and wiz khalifa."). "'80s
 * Rock" (Rick Astley, Cyndi Lauper) doesn't name classic rock either. No genre: any title.
 */
export function namesGenre(title, genre) {
  const words = norm(genre).split(' ').filter(Boolean);
  if (!words.length) return true;
  const esc = w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^| )(${words.map(esc).join(' ')}|${words.map(esc).join('')})s?( |$)`).test(norm(title));
}

// Words a typed playlist name may have or not: they don't tell playlists apart ("top indie hits 2015" names "Indie 2015")
const FILLER_WORDS = new Set(['the', 'a', 'an', 'of', 'and', 'top', 'best', 'greatest', 'hits', 'hit', 'songs', 'song', 'playlist', 'music', 'all', 'time', 'essential', 'essentials']);

/**
 * Whether a playlist's title names what was typed for the Playlist: each of its words that tells playlists apart
 * ("indie", "2015"; not "top", "hits"), as a word in the title, in any case or punctuation, plural or not, run together
 * too ("hiphop" for "Hip-Hop"). YouTube Music's playlist search is loose: for "top indie hits 2015" its first was
 * "'90s Alternative". Only filler words: any title.
 */
export function namesPlaylist(title, name) {
  const words = norm(title).split(' ').filter(Boolean);
  const have = new Set([...words, ...words.slice(1).map((w, i) => words[i] + w)].flatMap(w => [w, w.replace(/s$/, '')]));
  return norm(name).split(' ').filter(w => w && !FILLER_WORDS.has(w)).every(w => have.has(w) || have.has(w.replace(/s$/, '')));
}

/** The playlist searches the filters make: one per decade, "90s rock" (a genre) or "90s hits". */
export function catalogQueries(filters = {}, thisYear) {
  const genre = String(filters.genre ?? '').trim().toLowerCase();
  return decadesOf(filters, thisYear).map(d => `${decadeName(d)} ${genre || 'hits'}`);
}

const VERSION = /\b(remaster(ed)?|mono|stereo|single|radio|edit|version|mix|from|feat|ft|bonus|deluxe|anniversary|original|explicit|clean|re-?recorded|live|remix(ed)?|acoustic|demo)\b/i;
const BAD_VERSION = /\b(live|remix(ed)?|karaoke|instrumental|a ?cappella|acapella|sped ?up|slowed|reverb|8d|demo|acoustic|rehearsal|commentary|interview|skit|cover)\b/i;
const BAD_SOURCE = /karaoke|tribute|lullab|sing-?along|8-?bit|string quartet|piano covers|workout|ringtone|in the style of|nightcore/i;

/** Lower case, no accents, words only: names compared as people read them. */
export const norm = s => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** The title people know: no " - 2011 Remaster", "(feat. X)", " - Radio Edit". */
export function cleanTitle(name) {
  return String(name ?? '')
    .replace(/\s+-\s+(.+)$/, (m, tail) => (VERSION.test(tail) ? '' : m))
    .replace(/\s*[([]([^)\]]*)[)\]]/g, (m, inner) => (VERSION.test(inner) || /^\s*(with|feat|ft)\b/i.test(inner) ? '' : m))
    .trim();
}

/** A title's version text: what follows " - " and what sits in brackets ("Live and Let Die" has none). */
export function versionTail(name) {
  const s = String(name ?? '');
  const parts = [];
  const dash = s.indexOf(' - ');
  if (dash >= 0) parts.push(s.slice(dash + 3));
  for (const m of s.matchAll(/[([]([^)\]]*)[)\]]/g)) parts.push(m[1]);
  return parts.join(' | ');
}

/** A song's title that names a version a guess never uses: live, a remix, karaoke, sped up… */
export const isBadVersion = name => BAD_VERSION.test(versionTail(name));

/** Names (artists, an album, a channel) of a source a guess never uses: karaoke, tribute, lullaby… */
export const isBadSource = (...names) => BAD_SOURCE.test(names.flat().filter(Boolean).join(' | '));

/** One id for every release of a song (a remaster, a single, a deluxe edition): main artist + clean title. */
export const trackId = ({ artist, title }) => `${norm(artist)}|${norm(cleanTitle(title))}`;

/**
 * A video's title with only the song's names left: nothing in brackets ("(Official Music Video)", "[HD]", "(Live at
 * …)"), nothing after a "|", no quotes. "Artist - Title" or "Title - Artist" stay as they are: the search takes both.
 */
export function videoName(title) {
  return String(title ?? '')
    .replace(/[([{【][^)\]}】]*[)\]}】]/g, ' ')
    .replace(/\s[|｜].*$/, ' ')
    .replace(/["“”«»]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Words of a text, padded, so a name is found only whole (" one " isn't in " someone "). */
const words = s => ` ${norm(s)} `;

/** Whether a song (its title as YouTube Music writes it) is the one a video's title names. */
export function sameSong(song, video) {
  const want = norm(cleanTitle(song).replace(/[([][^)\]]*[)\]]/g, ' '));
  return want !== '' && words(videoName(video)).includes(` ${want} `);
}

/** Whether one of the names (a song's artists) is in the texts (a video's title and channel, or the artist asked for). */
export function byArtist(names, ...texts) {
  const hay = words(texts.join(' '));
  return names.filter(Boolean).some(name => {
    const want = norm(String(name).replace(/\s+-\s+topic$/i, ''));
    return want !== '' && hay.includes(` ${want} `);
  });
}

const CHANNEL_NOISE = /\s*(-\s*topic|vevo|official)\s*$/i;

/**
 * A catalog song's likely Track id, before it's found (`trackId` once it is): an artist's song by its title; a
 * video's from "Artist - Title" (or "Title - Artist" when the channel is the artist), else the channel and the name.
 */
export function guessKey({ kind, title, artist, channel }) {
  if (kind === 'song') return trackId({ artist, title });
  const name = videoName(title);
  const by = String(channel ?? '').replace(CHANNEL_NOISE, '');
  const dash = name.indexOf(' - ');
  if (dash < 0) return trackId({ artist: by, title: name });
  const [a, b] = [name.slice(0, dash), name.slice(dash + 3)];
  return byArtist([by], b) && !byArtist([by], a) ? trackId({ artist: b, title: a }) : trackId({ artist: a, title: b });
}

/**
 * What a catalog song is looked up by (LRCLIB's timed lyrics, YouTube Music's song search): an artist's song, the artist
 * and its title; a video, its name, with its channel's artist before it when the name is the song's alone ("For the
 * Damaged" on "Blonde Redhead - Topic", as `guessKey` reads it). The title alone found other artists' songs of that name
 * first (yam, 2026-12-18: "also when doing artist "blonde redhead" and hits. i only got one song. something's broken with
 * the filtering.": "23" came back by Miley Cyrus, "The Dress" by Dijon, "For the Damaged" by Can Can, each passed over).
 */
export function searchName({ kind, title, artist, channel }) {
  if (kind === 'song') return `${artist} ${cleanTitle(title)}`;
  const name = videoName(title);
  const by = String(channel ?? '').replace(CHANNEL_NOISE, '').trim();
  return by && !name.includes(' - ') && !byArtist([by], name) ? `${by} ${name}` : name;
}

/**
 * A Track for the next Guess: the catalog's songs within the Pool in order, most watched first (yam, 2026-12-16:
 * "actually the hits are bad. they should start with the top hits. not randomize."), the first that comes back ready
 * (`prepare`: found on YouTube Music, pulled, with timed lyrics). Songs of this Game (`played`) never come back; Seen
 * songs only once every other song in the Pool was tried. A catalog song's key is its likely Track id; once found, the
 * Track's own id is checked too, and a Track passed over is handed to `discard` (its audio let go), unless a Guess
 * holds its song (`keep`): picked in order, each pick ahead found the one before's song again and let it go, its file
 * deleted before its singer's line was read (2026-12-16; yam: "now the program can find the singer's line almost
 * never"). The pick says which catalog song it came from (`song`), so the picks after it leave that out by its key.
 * @param {object} o
 * @param {{ key: string }[]} o.catalog the filters' songs, best first (`catalogFor`)
 * @param {object} o.filters the setup's filters (+ pool)
 * @param {(song: object) => Promise<{ track: { id: string } } | null>} o.prepare the song made a Track, or null
 * @param {(found: object) => void} [o.discard] a Track found but not used
 * @param {Set<string>} [o.keep] the videos the Guesses hold (on screen and picked ahead): never discarded
 * @param {Set<string>} [o.seen] ids of the songs already seen (sung or skipped)
 * @param {Set<string>} [o.played] ids of this Game's songs: never again in it, Pool dry or not
 * @param {(song: object) => boolean} [o.missed] the songs known to be no Track (`Store.missed`): left out before the tries
 * @param {() => boolean} [o.live] whether the pick's still wanted, asked before each song tried (yam, 2026-12-18: a pick
 *   for "blonde redh", the artist half typed on the phone, went on through its 8 tries after the name was finished)
 * @returns {Promise<object | null>} what `prepare` gave + `song` (the catalog song), or null when nothing (new) is left; throws when every song
 *   tried failed with an error (the server or YouTube down). A Track from outside the years' decades is let go.
 */
export async function pickTrack({ catalog, filters = {}, prepare, discard = () => {}, keep = new Set(), seen = new Set(), played = new Set(), missed = () => false, tries = TRIES, live = () => true }) {
  const { from, to } = poolRange(catalog.length, filters);
  const pool = catalog.slice(from, to).filter(song => !played.has(song.key) && !missed(song));
  const fresh = pool.filter(song => !seen.has(song.key)); // so a Game goes down the Pool, and the next goes on from there
  const again = pool.filter(song => seen.has(song.key)); // tried only once the fresh ones ran out
  let lastError = null;
  for (const [i, song] of [...fresh, ...again].slice(0, tries).entries()) {
    if (!live()) return null; // its filters changed (a name still being typed): no more lookups for them
    let found;
    try {
      found = await prepare(song);
    } catch (err) {
      if (err?.blocked) throw err; // YouTube's bot check: every song would be refused alike, so no use trying the next
      lastError = err;
      continue;
    }
    if (!found) continue;
    if (played.has(found.track.id) || (i < fresh.length && seen.has(found.track.id)) || !inYears(found.track.year, filters)) {
      if (!keep.has(found.track.video)) discard(found); // never a song a Guess holds: its file would go from under it
      continue;
    }
    return { ...found, song };
  }
  if (lastError) throw lastError;
  return null;
}
