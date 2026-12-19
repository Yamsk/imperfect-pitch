// LRC lyrics ("[mm:ss.xx] line"): the timed lines, the first sung line, the Opening's line, and the line at a moment.

const STAMP = /^\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/;
const WORD_STAMP = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g;
const CREDIT = /^(lyrics?|words|written|composed|composer|lyricist|music|produced|producer|arranged|songwriters?)(\s+by\b|\s*:)/i;
const CJK_CREDIT = /作词|作曲|编曲|作詞|編曲/;

/**
 * @param {string} text LRC
 * @returns {{ time: number, text: string }[]} by time; a line with several stamps appears once per stamp
 */
export function parseLrc(text) {
  const lines = [];
  let offset = 0;
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const tag = /^\s*\[offset:\s*([+-]?\d+)\s*\]/i.exec(raw);
    if (tag) {
      offset = Number(tag[1]) / 1000;
      continue;
    }
    const times = [];
    let rest = raw.trim();
    for (let m; (m = STAMP.exec(rest)); rest = rest.slice(m[0].length).trimStart()) {
      times.push(Number(m[1]) * 60 + Number(m[2]) + (m[3] ? Number(`0.${m[3]}`) : 0));
    }
    if (!times.length) continue;
    const words = rest.replace(WORD_STAMP, '').replace(/\s+/g, ' ').trim();
    for (const time of times) lines.push({ time, text: words });
  }
  // [offset:+n] means the lines come n ms sooner.
  return lines.map(l => ({ ...l, time: Math.max(0, l.time - offset) })).sort((a, b) => a.time - b.time);
}

/**
 * Filler: a lyric line that isn't the song's words yet (yam, 2026-12-16: "can we also tell which lyrics are filler and
 * not the actual song start, for example: "Woah, woah", "ohhhhh" etc. and then skip them to the actual lyrics?").
 * Every word in it is a sound or a section's name: sounds = `FILLER.sounds` run together or not ("lalala",
 * "sha-ba-da-ba") or `FILLER.alone`, as spelled with any letter held ("ohhhhh" is "oh", "yeaaah" is "yeah"); a
 * section = "[Intro]", "(Instrumental)". One real word makes it a lyric ("Oh no, I see", "Hey Jude, don't make it
 * bad"), and so does a word only some sounds spell ("me", "mama", "home", "away"). A count isn't Filler: songs sing
 * theirs ("One, two, three, four" is Feist's 1234's first line).
 */
export const FILLER = {
  sounds: ['la', 'na', 'da', 'dah', 'di', 'do', 'du', 'dum', 'ba', 'ha', 'he', 'ho', 'sha', 'oh', 'ah', 'uh', 'wo', 'ya', 'ye', 'yeah', 'hey'],
  alone: ['o', 'a', 'm', 'hm', 'mhm', 'aw', 'ow', 'oi', 'ay', 'ey', 'eh', 'huh', 'nah', 'yay', 'yo', 'yah', 'yea', 'yeh', 'wah', 'woah', 'whoa', 'bah', 'bop', 'wop', 'aha', 'sho'],
  sections: ['intro', 'verse', 'pre', 'chorus', 'hook', 'bridge', 'refrain', 'interlude', 'break', 'solo', 'instrumental', 'outro', 'music'],
};
const SOUNDS = new RegExp(`^(?:${FILLER.sounds.join('|')})+$`);
const NOT_SOUNDS = new Set([...FILLER.alone, ...FILLER.sections]);
const held = word => word.replace(/(\p{L})\1+/gu, '$1'); // "ohhhhh" → "oh"

/** Whether a lyric line is Filler (`FILLER`): sounds or a section's name, and no word of the song. */
export function filler(text) {
  const words = String(text ?? '').toLowerCase().replace(/['’]/g, '').split(/[^\p{L}]+/u).filter(Boolean);
  return words.length > 0 && words.every(w => NOT_SOUNDS.has(w) || NOT_SOUNDS.has(held(w)) || SOUNDS.test(held(w)));
}

/**
 * The first line that is sung: words, not a credit or an "Artist - Title" header, and past any Filler ("Woah, woah",
 * "Ohhhhh": the Opening is the song's first words). Lyrics of Filler alone keep their first line.
 */
export function firstLine(lines, { title = '', artist = '' } = {}) {
  const t = title.toLowerCase(), a = artist.toLowerCase();
  const sung = ({ text }) => {
    if (!/\p{L}/u.test(text) || CREDIT.test(text) || CJK_CREDIT.test(text)) return false;
    const low = text.toLowerCase();
    return !(low.includes(' - ') && ((t && low.includes(t)) || (a && low.includes(a))));
  };
  let index = lines.findIndex(l => sung(l) && !filler(l.text));
  if (index < 0) index = lines.findIndex(sung);
  return index < 0 ? null : { ...lines[index], index };
}

/** A line in brackets alone: a backing voice or an ad-lib ("(yeah)", "(say it again)"), another voice. */
const ASIDE = /^[([].*[)\]]$/;

/** Whether a line is sung words: not empty, Filler or an aside. */
const sung = text => /\p{L}/u.test(text) && !filler(text) && !ASIDE.test(text.trim());

/** The sung line at or after `index`, with its index; null when there's none. */
function sungFrom(lines, index) {
  for (let i = Math.max(0, index); i < lines.length; i++) if (sung(lines[i].text)) return { ...lines[i], index: i };
  return null;
}

/** A line's words as the lyrics repeat them: lower case, no punctuation. */
const wordsOf = text => String(text).toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** s since a line was last sung for it to count as coming back (a chorus), not sung over and over (an outro's vamp). */
export const CHORUS = { gap: 20 };

/**
 * The chorus's first line: of the sung lines from `first` on, the one that comes back most (sung again CHORUS.gap s or
 * more after it was last sung: a chorus returns, an outro's line sung eight times in a row doesn't; twice at least; a
 * tie goes to the one sung first), where it's first sung. null when no line comes back.
 */
export function chorusLine(lines, first) {
  const seen = new Map(); // words → { returns, last, at }
  for (let i = first.index; i < lines.length; i++) {
    if (!sung(lines[i].text)) continue;
    const line = { ...lines[i], index: i }, key = wordsOf(line.text);
    const had = seen.get(key);
    if (!had) seen.set(key, { returns: 1, last: line.time, at: line });
    else {
      if (line.time - had.last >= CHORUS.gap) had.returns++;
      had.last = line.time;
    }
  }
  let best = null;
  const beats = (a, b) => a.returns > b.returns || (a.returns === b.returns && a.at.index < b.at.index);
  for (const s of seen.values()) if (s.returns >= 2 && (!best || beats(s, best))) best = s;
  return best?.at ?? null;
}

/**
 * Where the Peak's line is (s). `within`: how far past a line's start the Peak can fall and still be that line's; past
 * it the line is over (a gap no line is stamped in, a solo). `next`: then, or on a break, Filler or an aside, the next
 * sung line if it starts this soon after the Peak (people seek to just before what they want); later than that, the
 * Peak is the music's (a solo, a jam) and the chorus stands in. 2026-12-19, the 191 songs read: 12 Peaks past `within`;
 * the next line 0–5.4 s on in 7 (Title and Registration 0.3, Exit Music 1.8, Paranoid Android 3.2), 22–127 s on in 5
 * (Pyramid Song, Keep On Lying's jam, Soul Meets Body, Way Down We Go, Necessary Evil).
 */
export const PEAK = { within: 6, next: 10 };

/**
 * The line the Opening starts on, the one a Guess sings (yam, 2026-12-19: "can we know where the best/popular part of
 * the song is and then maybe sing that part? like a preview....", then "sounds good. let stry"): the one sung at the
 * song's Peak (its most replayed moment, YouTube's "Most replayed": the Track's `peak`, a song time), or the next sung
 * one when that's a break, Filler or an aside, or when the Peak is over `PEAK.within` past its start, if it comes within
 * `PEAK.next`; with no graph, or a Peak no line is near, the chorus's first line (`chorusLine`); else the first sung line
 * (`firstLine`), where the Opening was until then.
 */
export function openingLine(lines, { title = '', artist = '', peak = null } = {}) {
  const first = firstLine(lines, { title, artist });
  if (!first) return null;
  if (Number.isFinite(peak) && peak >= first.time) {
    const at = lineAt(lines, peak);
    const line = sungFrom(lines, peak - lines[at].time <= PEAK.within ? at : at + 1);
    if (line && line.index >= first.index && (line.index === at || line.time - peak <= PEAK.next)) return line;
  }
  return chorusLine(lines, first) ?? first;
}

/**
 * Whether a lyric's timing can be sung: none of its first `count` sung lines runs faster than `maxRate` words a second
 * to the next line. LRCLIB has entries with every line stamped within the song's first second (2026-12-15: two of bad
 * guy's, its first two lines 0.01 s apart), which put the Opening and the start point at 0 s.
 */
export function singable(lines, { title = '', artist = '', count = 3, maxRate = 10 } = {}) {
  const first = firstLine(lines, { title, artist });
  if (!first) return true; // nothing sung to judge
  for (let i = first.index, n = 0; i < lines.length && n < count; i++) {
    if (!/\p{L}/u.test(lines[i].text)) continue;
    n++;
    const next = lines.slice(i + 1).find(l => l.time > lines[i].time);
    if (!next) break;
    const words = lines[i].text.split(/\s+/).filter(w => /\p{L}/u.test(w)).length;
    if (words / (next.time - lines[i].time) > maxRate) return false;
  }
  return true;
}

/**
 * How much a Guess sings, its Opening: its line, and the next ones while that's too little to sing. A first line of a
 * word or two (under `minChars` letters: "Ooh"), or lines lasting under `least` s to the line after them (yam,
 * 2026-12-19: "lets add another rule, if the timeframe for singing is shorter than x, take the next line and make the
 * user sing that as well. get me?", then "yes 4 secs good": 16 of the 29 Peak lines read by then were under 4 s, and 73
 * of all 211 lines). A line is taken only when it comes within `within` s of the one before (never past a break), and
 * the whole is at most `max` s ("also do a max of 12 let say?"; it had been 10).
 */
export const OPENING = { least: 4, max: 12, minChars: 16, within: 5 };

/** The next line with words after `line`, never an aside (another voice); null at the end. */
function nextSung(lines, line) {
  const at = lines.findIndex((l, i) => i > line.index && /\p{L}/u.test(l.text) && !ASIDE.test(l.text.trim()));
  return at < 0 ? null : { ...lines[at], index: at };
}

/** When the line after `line` starts (s): the next stamp, an empty one too (a break); Infinity at the end. */
const afterOf = (lines, line) => lines.slice(line.index + 1).find(l => l.time > line.time)?.time ?? Infinity;

/** The Opening's lines (with their index): `first`, and the next ones while it's too little to sing (`OPENING`). */
function openingLines(lines, first, { least = OPENING.least, max = OPENING.max, minChars = OPENING.minChars, within = OPENING.within } = {}) {
  const out = [first];
  for (let last = first, next; (next = nextSung(lines, last)) && next.time - last.time <= within && next.time < first.time + max; last = next) {
    const word = out.length === 1 && first.text.length < minChars; // a word or two
    if (!word && Math.min(afterOf(lines, last), first.time + max) - first.time >= least) break;
    out.push(next);
  }
  return out;
}

/** What to sing: the Opening's words, a line each (`OPENING`). */
export function opening(lines, first, opts) {
  return openingUntil(lines, first, openingSpan(lines, first, opts).end);
}

/** When the track sings the Opening (s): from its first line to the line after its last, at most `OPENING.max` long. */
export function openingSpan(lines, first, opts = {}) {
  const last = openingLines(lines, first, opts).at(-1);
  return { start: first.time, end: Math.min(afterOf(lines, last), first.time + (opts.max ?? OPENING.max)) };
}

/**
 * The Opening's words as far as `end` (s): its first line, and the lines with words after it that start before then,
 * never an aside. As it's sung now, or as far as it was read before (a stored span, `lineFor`).
 */
export function openingUntil(lines, first, end) {
  const out = [first.text];
  for (let i = first.index + 1; i < lines.length && lines[i].time < end - 1e-6; i++) {
    if (/\p{L}/u.test(lines[i].text) && !ASIDE.test(lines[i].text.trim())) out.push(lines[i].text);
  }
  return out;
}

/** Index of the line playing at time t (s): the last one started, or -1 before the first. */
export function lineAt(lines, t) {
  let lo = 0, hi = lines.length - 1, found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time <= t) { found = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return found;
}
