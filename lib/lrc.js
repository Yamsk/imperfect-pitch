// LRC lyrics ("[mm:ss.xx] line"): the timed lines, the first sung line, and the line at a moment.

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

/** The Opening's lines (with their index): the first line, and the next too when the first is only a word or two. */
function openingLines(lines, first, { minChars = 16, within = 5 } = {}) {
  const out = [first];
  const at = lines.findIndex((l, i) => i > first.index && /\p{L}/u.test(l.text));
  const next = at < 0 ? null : { ...lines[at], index: at };
  if (first.text.length < minChars && next && next.time - first.time <= within) out.push(next);
  return out;
}

/** What to sing: the first line, and the next as well when the first is only a word or two ("Ooh"). */
export function opening(lines, first, opts) {
  return openingLines(lines, first, opts).map(l => l.text);
}

/** When the track sings the Opening (s): from its first line to the line after it, at most `max` long. */
export function openingSpan(lines, first, { max = 10, ...opts } = {}) {
  const last = openingLines(lines, first, opts).at(-1);
  const after = lines.slice(last.index + 1).find(l => l.time > last.time);
  return { start: first.time, end: Math.min(after?.time ?? Infinity, first.time + max) };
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
