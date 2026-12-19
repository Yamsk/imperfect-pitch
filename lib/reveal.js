// The Reveal, as the singer comes in (yam, 2026-12-15: "can we also do a diff between what i sang and what we find
// in the song's vocal melody?"; then "no need for me to do the nailed or not... just give the answer along with the
// playing of the song."): the singer's key, the Offset between yam's Singing and the singer's own line, the Verdict
// (Nailed it when the Offset is 0), and that line laid over yam's on the trail. Read from the two lines' notes, never from key names (a short line can
// read as its relative major or minor). yam often sings on past the Opening, so the comparison reads the part of
// the Singing the singer's line fits over. Pure: tested in Node.

import { compare, histogram, transposeKey, tuningOffset } from './key.js';
import { sungFrames } from './melody.js';

export const SURE = { r: 0.5, margin: 0.08 }; // a comparison this clear or better is shown
const NOTES = 2;     // the singer's line needs this many notes, each at least SHARE of it: one held note can't place a key
const SHARE = 0.1;
const AROUND = 0.2;  // s of the Original read past each end of the Opening
const ENOUGH = 0.6;  // s of the singer's line inside the Opening; less → the whole pull is read
const FIT = { cover: 0.4, r: 0.7 }; // a fit at least this good picks out yam's part over the Opening
const EDGE = 0.25;   // s of the Singing taken past each end of that part
const PART = 0.5;    // s: a part shorter than this is too little to read; the whole Singing is read
const STEP = 0.04;   // s between the moves tried
const STRETCHES = [0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.15, 1.2, 1.25, 1.3, 1.4, 1.5]; // yam's pace against the singer's (a cappella runs fast)
const GRID = 0.02;   // s: yam's frames are looked up at this resolution
const TURN = Array.from({ length: 120 }, (_, i) => [Math.cos((Math.PI * i) / 60), Math.sin((Math.PI * i) / 60)]); // a 10th of a semitone a step

const middle = list => [...list].sort((a, b) => a - b)[list.length >> 1];

/** How the singer's line is drawn and played: σ of the smoothing (s), the longest break glided across (s), and the leap
 * that starts a new stroke (semitones, as the trail draws: viz.js JUMP). */
export const STEADY = { sigma: 0.07, bridge: 0.12, jump: 4 };

/**
 * The singer's line as it's drawn and played (yam, 2026-12-15: "can we make the singer's line a bit less jittery? so
 * like more lerping, less dynamic/sensitive"): each stroke smoothed over its neighbours in song time (a Gaussian, σ =
 * `sigma`: the frame-to-frame wobble and the vibrato go, a change of note glides), and a break up to `bridge` s (a
 * consonant, a quick breath) glided across; a longer rest, or a leap of `jump` semitones, starts a new stroke. On
 * the real lines (2026-12-15) σ 50 ms left Adele's vibrato rippling; 70 ms held notes flat. The comparison never reads
 * it: it reads the frames.
 * @param {{ t: number, at: number, midi: number, cut: boolean }[]} line in song order
 */
export function steady(line, { sigma = STEADY.sigma, bridge = STEADY.bridge, jump = STEADY.jump } = {}) {
  const strokes = [];
  for (const [i, p] of line.entries()) {
    const prev = line[i - 1];
    if (!prev || p.at - prev.at > bridge || Math.abs(p.midi - prev.midi) >= jump) strokes.push([]);
    strokes.at(-1).push(p);
  }
  const reach = 3 * sigma;
  return strokes.flatMap((stroke, s) => stroke.map((p, i) => {
    let sum = 0, weight = 0;
    for (let j = i; j >= 0 && p.at - stroke[j].at <= reach; j--) {
      const w = Math.exp(-0.5 * ((p.at - stroke[j].at) / sigma) ** 2);
      sum += w * stroke[j].midi;
      weight += w;
    }
    for (let j = i + 1; j < stroke.length && stroke[j].at - p.at <= reach; j++) {
      const w = Math.exp(-0.5 * ((stroke[j].at - p.at) / sigma) ** 2);
      sum += w * stroke[j].midi;
      weight += w;
    }
    return { ...p, midi: sum / weight, cut: s > 0 && i === 0 };
  }));
}

/**
 * Where the singer's line sits in yam's Singing, whatever key each sang in: the move and pace that line the two up
 * note for note (the gap between them steadiest, the same interval all along), or null when none does.
 * @param {{ t: number, midi: number }[]} sung yam's frames (trail time, in order)
 * @param {{ t: number, midi: number }[]} line the singer's frames (song time, in order)
 * @returns {{ start: number, stretch: number } | null} start = where the line's first frame lands in trail time
 */
export function fit(sung, line) {
  if (!sung.length || !line.length) return null;
  const s0 = sung[0].t, s1 = sung.at(-1).t;
  const o0 = line[0].t, length = line.at(-1).t - o0;

  const cells = Math.floor((s1 - s0) / GRID) + 1;
  const grid = new Float64Array(cells).fill(NaN);
  for (const f of sung) grid[Math.round((f.t - s0) / GRID)] = f.midi;
  const pitchAt = t => {
    const i = Math.round((t - s0) / GRID);
    for (const j of [i, i - 1, i + 1]) if (j >= 0 && j < cells && !Number.isNaN(grid[j])) return grid[j];
    return NaN;
  };

  // Every move and pace: how much of the line lies over the Singing (cover) and how steady the gap is there (r: 1 =
  // one interval all along). A slight lean to yam's own start and pace, so a line that fits anywhere stays put.
  const tried = Math.ceil(line.length / 2);
  let best = null, bestScore = -Infinity;
  for (const stretch of STRETCHES) {
    for (let start = s0 - length * stretch; start <= s1; start += STEP) {
      let c = 0, s = 0, n = 0;
      for (let i = 0; i < line.length; i += 2) {
        const m = pitchAt(start + (line[i].t - o0) * stretch);
        if (Number.isNaN(m)) continue;
        const [x, y] = TURN[Math.round(((((line[i].midi - m) % 12) + 12) % 12) * 10) % 120];
        c += x;
        s += y;
        n++;
      }
      if (!n) continue;
      const cover = n / tried, r = Math.hypot(c, s) / n;
      const score = cover * r * r - 0.1 * Math.abs(Math.log(stretch)) - (0.02 * Math.abs(start - s0)) / Math.max(length, 1);
      if (score > bestScore) {
        bestScore = score;
        best = { start, stretch, cover, r };
      }
    }
  }
  return best && best.cover >= FIT.cover && best.r >= FIT.r ? { start: best.start, stretch: best.stretch } : null;
}

/**
 * The Line check, the melody check's Whole line (yam, 2026-12-15: "add another mode to this thing. where it tests the
 * whole line and not just the first note"; 2026-12-16: "we need to compare the two lines. we give the user 2 secs to
 * sing and record that, then compare iwth the 2 secs of the actual song", then "lock itself but 2 secs was just a
 * example. it needs to depend on the song and the time the line starts/ends"): yam's Turn, from yam's first note for
 * as long as the singer sings the line, against that line from where the singer comes in, note by note.
 *   min = s: a shorter note isn't judged (a slide, a
 *   grace note; on 44 real lines 0.12 left a fast one like Shake It Off without notes, 0.08 judged slides) and a
 *   shorter run of voice is a blip; inset = the share of each note left out at each end (two singers change notes a
 *   little apart); sigma = s of smoothing the singer's notes are read through (vibrato out, quick notes kept); gap =
 *   s: the same note after a longer break is a second note; run = s: voice broken for longer starts a new run;
 *   search = s either side of the lyric's time the singer may come in (LRCLIB's: 0.75 s early to 0.26 s late on 8
 *   real songs); past = s past the lyric's time the line's body is still on; breath = s of silence that ends a phrase
 *   (`singerLine`: a run that far before the line's body isn't its pickup); slide = s the two starts may sit apart either way, tried every `step`; paces = yam's pace against
 *   the singer's (1.1 = yam takes 10% longer); slack = the Turn's length against the singer's line (× and + s), for
 *   yam singing it slower, with no count-in. With one (the click sets the pace and where the singer comes in):
 *   metered = the paces tried; drift = s the two starts may sit apart either way, at most half a beat. leeway = s a
 *   note of yam's may start early or late and still be the singer's note there (yam, 2026-12-16: "so when a user plays
 *   the right notes but not exaclty on beat it wont count as a loss"). plain = what moving the lay off the plain one
 *   costs, in notes matched: per s of slide, per unit of |ln pace|, per s the singer's start sits off the lyric's time;
 *   leaning on the count-in after one (`counted`: on 44 real lines sung 0.1-0.15 s off the beat, a lay free to move
 *   followed the wobble and slid whole lines a note off). lay = the leeway the lay is picked with (without a count-in,
 *   a tighter one finds yam's pace). yours = how finely yam's notes are read: σ s and the shortest (a sung syllable can
 *   be 0.06 s; read as the singer's are, a short one went missing and its note with it).
 */
export const LINE = {
  min: 0.1, inset: 0.25, sigma: 0.04, gap: 0.05, run: 0.15, search: 1, past: 0.15, breath: 0.4, slide: 0.25, step: 0.02, start: 2, near: 1.5,
  paces: [0.8, 0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.15, 1.2, 1.25], slack: [1.2, 0.4],
  metered: [0.9, 0.95, 1, 1.05, 1.1], drift: 0.35, leeway: 0.25,
  plain: { counted: [2, 4, 0], free: [0.2, 0.2, 0.2] }, lay: { counted: 0.25, free: 0.1 }, yours: { sigma: 0.025, min: 0.06 },
};

/**
 * The notes in a line: steady stretches on one semitone (the singer's tuning out), at least LINE.min long (yam's, read
 * more finely: LINE.yours, on the singer's tuning).
 * @param {{ t: number, midi: number, w: number }[]} frames the singer's (song time) @param {number} hop s a frame
 * @param {{ sigma?: number, min?: number, tuning?: number }} [o] tuning = the grid the notes are rounded on (semitones
 *   off A440's): the frames' own unless given
 * @returns {{ start: number, end: number, note: number }[]} note = MIDI, the tuning out
 */
export function notesOf(frames, hop, { sigma = LINE.sigma, min = LINE.min, tuning = tuningOffset(frames) } = {}) {
  if (!frames.length) return [];
  const notes = [];
  let cur = null;
  for (const p of steady(frames.map(f => ({ t: f.t, at: f.t, midi: f.midi, cut: false })), { sigma })) {
    const note = Math.round(p.midi - tuning);
    if (cur && note === cur.note && p.at - cur.last <= LINE.gap) {
      cur.last = p.at;
      continue;
    }
    if (cur) notes.push(cur);
    cur = { start: p.at, last: p.at, note };
  }
  notes.push(cur);
  return notes.map(n => ({ start: n.start, end: n.last + hop, note: n.note })).filter(n => n.end - n.start >= min);
}

/**
 * The singer's tuning around the Opening (semitones off A440's grid): the grid both lines are read on, so how far
 * yam sat from the record is what counts, never where each sat against A440 (yam, 2026-12-16: "also tame impala - my
 * old ways [...] scored me low even tho i was on the right key", then "also let it happen [...] was pretty good and got
 * a "you sang 1 semitone high"": each line on its own grid, yam 45 cents under the record (A + 46 cents against the
 * singer's B♭ − 13) read as a whole semitone low, and 48 cents over as a semitone high).
 */
export function singerTuning(original, span) {
  return tuningOffset(sungFrames(original, span.start - LINE.search, span.end + LINE.search));
}

/**
 * The key yam started in, against the singer's (yam, 2026-12-16: "if the person got the key(starting note) right and is
 * singing in the right scale.. thats the biggest chunk"): how far yam's notes sat from the singer's over the singer's
 * first LINE.start s of held notes (all of them when yam sang none there), the held-time-weighted median, to the
 * nearest semitone. Read over the whole line, a drift took the key: yam starts within half a semitone and drifts sharp
 * (Videotape: +37 cents, then +91 to +104 by the end; Let It Happen: +33, then +70 on the last held note). A wrong
 * note (over LINE.near semitones off) is the melody's, not the key's: left out while the notes near the singer's hold
 * half the time sung (Reptilia's E sung as C♯, 0.64 s, put the start at −59 cents for −34). What's left within the
 * semitone is yam's own tuning: yam sings with nothing to tune to, so every note is judged from it (`readTurn`).
 * @param {{ start: number, end: number, note: number, sung: number | null }[]} notes the Line check's, in order (sung
 *   on the singer's tuning)
 * @returns {{ offset: number, cents: number, tuning: number } | null} offset −5..+6 semitones, the singer's minus
 *   yam's (+2 = yam 2 low), as the Reveal's; cents = yam's minus the singer's (−600..600); tuning = yam's own against
 *   the singer's, within the semitone (−0.5..0.5 semitones: −0.35 = yam 35 cents flat of their notes); null when yam
 *   sang none of the notes
 */
export function startOf(notes) {
  const sung = notes.filter(n => n.sung != null);
  const first = [];
  let held = 0;
  for (const n of notes) {
    if (held >= LINE.start) break;
    held += n.end - n.start;
    if (n.sung != null) first.push(n);
  }
  const weight = ps => ps.reduce((sum, p) => sum + p.w, 0);
  const each = (first.length ? first : sung).map(n => ({ x: ((((n.sung - n.note) % 12) + 18) % 12) - 6, w: n.end - n.start }));
  const near = each.filter(p => Math.abs(p.x) <= LINE.near);
  const offs = (weight(near) * 2 >= weight(each) ? near : each).sort((a, b) => a.x - b.x);
  const all = weight(offs);
  let acc = 0;
  const x = offs.find(p => (acc += p.w) >= all / 2)?.x;
  if (x == null) return null;
  const offset = -Math.round(x);
  return { offset: offset <= -6 ? offset + 12 : offset || 0, cents: Math.round(x * 100), tuning: x - Math.round(x) };
}

/** Runs of voice in time-sorted frames: a break longer than LINE.run ends one; one shorter than LINE.min is a blip, left out. */
export function runsOf(frames, hop = 0) {
  const runs = [];
  let cur = null;
  for (const f of frames) {
    const end = f.t + (f.w ?? hop);
    if (cur && f.t - cur.end <= LINE.run) {
      cur.end = end;
      continue;
    }
    if (cur) runs.push(cur);
    cur = { start: f.t, end };
  }
  if (cur) runs.push(cur);
  return runs.filter(r => r.end - r.start >= LINE.min);
}

/** Where yam's Turn starts: yam's first note (the Singing's first run of voice, blips passed over), or null before it. */
export function turnStart(sung) {
  return runsOf(sung)[0]?.start ?? null;
}

/**
 * The singer's line in the Opening, from the Original alone: from where they come in near the lyric's time to the end
 * of their last run before the next line (as early or late as this one). Where they come in: the line's body (their
 * first run still on `LINE.past` after the lyric's time), and back from it over any pickup leading into it (runs a gap
 * shorter than `LINE.breath` apart), never over a breath (the line before's last word, an ad-lib) or a run already on
 * where the read begins (it began before: the line before's held note). Mid-song, as at the Peak, the singer is often
 * still on the line before at its lyric's time (2026-12-19: 11 of the first 14 Peak lines read had a run already on,
 * 3 a breath of 0.66-0.82 s after the line before's last word; the count, the Line check and the Duet were laid from
 * them, 0.3-1.3 s before the singer: yam, "ok now the issue is the duet. its really out of sync."). A pickup stays
 * (gaps of 0.16-0.37 s on the 191 lines stored, breaths 0.48 s and more).
 */
export function singerLine(original, span) {
  const runs = runsOf(sungFrames(original, span.start - LINE.search, span.end + LINE.search), original.hop);
  const opens = Math.max(span.start - LINE.search, original.from); // where the read begins
  const began = r => opens > original.hop && r.start <= opens + 1.5 * original.hop; // (nothing before a song's start)
  const near = runs.filter(r => Math.abs(r.start - span.start) <= LINE.search && !began(r));
  let at = near.findIndex(r => r.end > span.start + LINE.past);
  if (at < 0) at = near.length - 1; // all over by then: from the last, back over its pickups
  while (at > 0 && near[at].start - near[at - 1].end < LINE.breath) at--;
  const first = near[at];
  if (!first) return null;
  const next = span.end + (first.start - span.start);
  const end = Math.max(...runs.filter(r => r.start >= first.start && r.start < next - LINE.min).map(r => Math.min(r.end, next)));
  return { start: first.start, end };
}

/**
 * How long yam's Turn runs (s), from yam's first note: the singer's line × slack, at most the Opening's span +
 * LINE.search; the span when the Original isn't in yet or has no voice near the lyric's time.
 */
export function turnLength(original, span) {
  const length = span.end - span.start;
  const line = original?.pitches?.length ? singerLine(original, span) : null;
  if (!line) return length;
  return Math.min(length + LINE.search, (line.end - line.start) * LINE.slack[0] + LINE.slack[1]);
}

/**
 * The click: the song's beat, doubled or halved into slowest..fastest BPM; count = clicks before the singer's bar: one
 * bar of the song's beat, as a DAW counts in on its record button (yam, 2026-12-16: "and also still the countdown is confusing now, why? just make it like when in ableton you add a countdown to the rec button."): counted 1 2 3 4, each bar's 1
 * marked (`down`: its click accented), yam coming in on the next 1. It had counted down (4 3 2 1; yam: "lets also do
 * the countdown from 5-1 instead of 1-5"), so the last click before yam's go read "1", a musician's downbeat, then
 * five (a beat early: "the countdown is now always from 5-0 it should be according to the beat like before"); early = how much of a beat the singer
 * may come in ahead of a beat and still be on it; tail = how far the Turn runs past the singer's line (× a beat, at
 * least + s): room to come in late; tempo = the count's BPM with no beat read.
 */
/** Where an Original's tempo came from (its `tempoFrom`: original.mjs), as the Count-in's log and `npm run turn` say it. */
export const TEMPO_FROM = { reccobeats: "ReccoBeats' tempo", deezer: "Deezer's tempo", song: "the whole song's tempo", opening: 'the tempo read round the line' };

export const CLICK = { slowest: 60, fastest: 140, count: 4, early: 0.25, tail: [2, 1], tempo: 100 };

/** The song's bars on the click's grid (`barAt`). */
export const BAR = {
  fit: 0.15,  // of a click a bar's length may sit off a whole number of clicks
  near: 0.25, // of a click a bar's 1 may sit off the click's grid
  fewest: 3,  // bars' 1s at least: two gaps to tell the bar's length by
  pickup: 1.25, // beats (quarters of the bar, as 4/4 counts) the singer may come in ahead of a bar's 1, the count on it
};

/**
 * The bar's 1 at or before where the singer comes in, on the click's grid (yam, 2026-12-19, on the downbeat reader:
 * "lets try 1."), from where the song's bars start (the Original's `downbeats`: Beat This! on the Mac): the bar's
 * length (the median gap between its 1s) a whole number of clicks, 2 to 8 (within BAR.fit); which click of the bar is
 * its 1 = the one most of the 1s sit on (within BAR.near of a click; more than half must agree); the 1 at or before
 * the click at or before `from` (CLICK.early of a click ahead of one counts as on it); or, when the singer comes in
 * BAR.pickup beats or less before the next 1, that one: a pickup, the line's 1 after it (2026-12-19, How to Save a
 * Life's Peak line, its first note on the 4 and held over the bar: the count ended on the 1 before it, a whole bar
 * early, and yam came in on its end, the line's 1 there, on two takes of four; on yam's Turns of songs whose singer
 * comes in on the 4, yam came in on the next 1 on 6 of 12, on the one before on none). null when there aren't
 * BAR.fewest 1s or they don't sit on the grid: the count ends as it did.
 * @param {number[] | null | undefined} downbeats song times @param {{ beat0: number, period: number, from: number }} grid
 * @returns {{ at: number, clicks: number } | null} at = the bar's 1 (song time, on the grid); clicks = in a bar
 */
export function barAt(downbeats, { beat0, period, from }) {
  const ones = (downbeats ?? []).filter(Number.isFinite).sort((a, b) => a - b);
  if (ones.length < BAR.fewest || !(period > 0) || !Number.isFinite(beat0)) return null;
  const gaps = ones.slice(1).map((t, i) => t - ones[i]).sort((a, b) => a - b);
  const bar = gaps[gaps.length >> 1] / period, clicks = Math.round(bar);
  if (clicks < 2 || clicks > 8 || Math.abs(bar - clicks) > BAR.fit) return null;
  const votes = new Array(clicks).fill(0);
  for (const t of ones) {
    const k = (t - beat0) / period, near = Math.round(k);
    if (Math.abs(k - near) <= BAR.near) votes[((near % clicks) + clicks) % clicks]++;
  }
  const phase = votes.indexOf(Math.max(...votes));
  if (votes[phase] * 2 <= ones.length) return null;
  const k = Math.floor((from - beat0) / period + CLICK.early);
  const at = beat0 + (k - ((((k - phase) % clicks) + clicks) % clicks)) * period, next = at + clicks * period;
  return { at: next - from <= (BAR.pickup * clicks * period) / 4 ? next : at, clicks };
}

/**
 * The count-in and the Turn, for Whole line (yam, 2026-12-16: "we need to do a count in with the riht tempo. then while
 * we record also play the metronome."): CLICK.count clicks on the song's own beat, ending where the singer's bar
 * starts, and the singer's line keeps its place after it (yam, the same day: "the melody can start on the bar start,
 * or be a bit late. the beats are where the bar starts not where the melody starts."). Which beat is the bar's 1 isn't
 * read yet: the count ends on the song's beat at or before the singer's first note (CLICK.early ahead of one counts as
 * on it), and a line sung from a bar start before that still lands (`readTurn` lays it from yam's first note). The
 * click goes on through the line and CLICK.tail past it. Song times throughout. **Always a Count-in** (yam, 2026-12-16:
 * "some song dont do the countdown, we have to always do the countdown fix this once and for all"): a beat the reader
 * only guessed at (`readBeat`: no clear one) counts in at its tempo and clicks on under the Turn like the song's own
 * (yam, 2026-12-16, of Let It Be and Strawberry Fields Forever's: "also the metronome stops while i sing, why? it was
 * there."), and with none read, CLICK.tempo counts in to where the singer comes in, the count alone (no tempo of the
 * song's to keep: 100 BPM under the Turn would pull yam off the
 * song's). No singer's voice near the lyric's time (or no Original): the count ends on the lyric's time, and the Turn
 * runs the Opening.
 * @param {{ from: number, hop: number, pitches: (number|null)[], bpm?: number | null, beat0?: number | null, clear?: boolean } | null} original
 * @param {{ start: number, end: number }} span the Opening's span in the song (s)
 * @returns {{ period: number, entry: number, from: number, until: number, go: number, clicks: { at: number, count: number, down: boolean, say: string }[], tempo: 'song' | 'guess' | 'none', found: boolean, bar: number | null }}
 *   period = s a click; entry = the beat the count ends on; from = where the singer comes in (the Turn's start: the
 *   line is laid from it); until = the Turn's end; clicks = song times (count 4..1, then 0 to until on the song's
 *   beat); tempo = where the count's tempo came from: the song's beat, the reader's guess at it, or none read;
 *   found = the singer's voice was found near the lyric's time (else from and until are the lyric's); go = song time
 *   "Sing!" shows (the count's end, or where the singer comes in later in the bar); say = what the ring shows on a click:
 *   the count's 1 2 3 4, then on from 1 to "Sing!" (the bar's beats, the count's end its 1), then nothing (the line)
 */
/**
 * The Duet's placing (yam, 2026-12-16: "also the duet doesnt work well. the user's line is delayed although on the grid
 * it looks inline."): the song time at which Your line's second `from` sounds, so yam's notes land on the singer's
 * notes the Line check laid them on (`readTurn`'s lay: yam's clock = the Turn's start + slide + (song time − start) ×
 * pace). It had added the slide where the lay takes it away, so yam came in twice the slide late (~0.2 s). Your line
 * plays at its own pace (faster or slower would move its pitch), so it's placed true at the middle of the singer's
 * line, and drifts least either side.
 * @param {{ start: number, end: number, slide: number, pace: number }} lay readTurn's: song times start and end
 * @param {number} turnStart the Turn's start @param {number} started Your line's start (both on the page's clock)
 * @param {number} from the second of Your line the Duet plays from
 */
export function duetAt(lay, turnStart, started, from) {
  const mid = (lay.start + lay.end) / 2;
  const sung = turnStart + lay.slide + (mid - lay.start) * lay.pace; // where yam sang the line's middle, on yam's clock
  return mid - (sung - started - from);
}

export function turnPlan(original, span) {
  const line = original?.pitches?.length ? singerLine(original, span) : null;
  const from = line?.start ?? span.start, end = line?.end ?? span.end;
  const beat = original?.bpm > 0 && Number.isFinite(original.beat0);
  const tempo = !beat ? 'none' : original.clear === false ? 'guess' : 'song'; // an Original from before `clear` had only clear beats
  let period = 60 / (beat ? original.bpm : CLICK.tempo);
  while (60 / period > CLICK.fastest) period *= 2;
  while (60 / period < CLICK.slowest) period /= 2;
  const grid = beat ? original.beat0 + Math.floor((from - original.beat0) / period + CLICK.early) * period : from;
  // The song's bar's 1 at or before the singer (the Original's `downbeats`, Beat This!'s; yam, 2026-12-19: "lets try
  // 1."), where its bar fits the count's four clicks: 4 to a bar, or 2 (a half-time click). On yam's 97 Turns of such
  // songs, yam came in where it puts the singer on 57, where the grid's beat did on 35; on the 9 of songs read 3 to a
  // bar (some of them 4/4: Videotape, How to Save a Life), 5 for 7. Else the grid's beat at or before the singer.
  const bar = beat ? barAt(original.downbeats, { beat0: original.beat0, period, from }) : null;
  const onBar = !!bar && CLICK.count % bar.clicks === 0;
  const entry = onBar ? bar.at : grid;
  const until = end + Math.max(CLICK.tail[1], CLICK.tail[0] * period);
  // "Sing!" (yam, 2026-12-19: "maybe when the bar starts and the singing only starts later in the bar, we can help the
  // user know when it should ACTUALLY sing. visually.", then "do 2 yes"): on the count's end, or where the singer comes
  // in when that's off it (more than CLICK.early of a click; on the click, within CLICK.early of one): later, the ring
  // counting the clicks on to it (`say`); sooner, a pickup (`barAt`: the count ends on the line's 1 after it), in the
  // count, on its 4 or between it and the 1, its numbers stopping there (yam, 2026-12-19, of Borderline's: "the vocals
  // start before the beat count... we have to make sure the player knows exactly when to start. if you start on the
  // Sing! its always delayed. which is off and strange."; on the line's 1 it came 0.3-1 beat after the singer on 13 of
  // the 239 stored lines, a whole beat on 9). The display alone: the clicks, the Turn and the Line check keep the
  // count's end and the singer's entry as they were (yam: "make sure not to break the sync").
  let go = entry;
  if (Math.abs(from - entry) > CLICK.early * period) {
    const on = entry + Math.floor((from - entry) / period + CLICK.early) * period;
    go = Math.abs(from - on) <= CLICK.early * period ? on : from;
  }
  const clicks = [];
  for (let k = -CLICK.count; entry + k * period <= until + 1e-9 && (k < 0 || tempo !== 'none'); k++) {
    const at = entry + k * period;
    const say = at >= go - 1e-6 ? '' : String(k < 0 ? CLICK.count + k + 1 : k + 1);
    clicks.push({ at, count: k < 0 ? CLICK.count + k + 1 : 0, down: (((k % CLICK.count) + CLICK.count) % CLICK.count) === 0, say });
  }
  return { period, entry, from, until, go, clicks, tempo, found: !!line, bar: onBar ? bar.clicks : null };
}

/**
 * The ring round the count and the Turn at time t (s, the clock the Turn's moments are on): during the count it loads
 * up from the count's first click to "Sing!" (`go`), full the moment yam comes in (yam, 2026-12-19: "the countdown
 * doesnt work well cuz im not sure when the sing will come. we should show it more obvious like the bar should do a
 * loading. the circualr bar i mean"); from then it fills again over the Turn, to its end. `phase` 'count', 'turn', or
 * null before the count (or with no count: nothing to load toward).
 * @param {{ start: number, length: number, go?: number, open?: number, clicks?: { t: number }[] }} turn @param {number} t
 */
export function ringAt(turn, t) {
  const open = turn.go ?? turn.open ?? turn.start, end = turn.start + turn.length;
  const share = (from, to) => (to > from ? Math.max(0, Math.min(1, (t - from) / (to - from))) : 1);
  if (t >= open) return { phase: 'turn', p: share(open, end) };
  const from = turn.clicks?.[0]?.t;
  if (from == null || t < from) return { phase: null, p: 0 };
  return { phase: 'count', p: share(from, open) };
}

/**
 * Which of yam's notes each of the singer's is matched to, in order: the pairs whose starts sit within `leeway` of
 * each other, nearer counting for more (each pair weighs 1 at no gap, 0 at `leeway`), the most weight in all.
 * @param {number[]} expected where the singer's notes start, laid over yam's (in order)
 * @param {number[]} onsets where yam's start (in order)
 * @returns {{ pair: number[], weight: number }} pair = for each of the singer's notes, the index of yam's it's matched
 *   to, or -1; weight = the pairs' in all
 */
export function matchNotes(expected, onsets, leeway) {
  const I = expected.length, J = onsets.length;
  const weight = (i, j) => 1 - Math.abs(expected[i] - onsets[j]) / leeway;
  const score = Array.from({ length: I + 1 }, () => new Float64Array(J + 1));
  for (let i = 1; i <= I; i++) {
    for (let j = 1; j <= J; j++) {
      const w = weight(i - 1, j - 1);
      score[i][j] = Math.max(score[i - 1][j], score[i][j - 1], w > 0 ? score[i - 1][j - 1] + w : -Infinity);
    }
  }
  const pair = new Array(I).fill(-1);
  for (let i = I, j = J; i > 0 && j > 0;) {
    const w = weight(i - 1, j - 1);
    if (w > 0 && score[i][j] === score[i - 1][j - 1] + w) pair[--i] = --j;
    else if (score[i][j] === score[i - 1][j]) i--;
    else j--;
  }
  return { pair, weight: score[I][J] };
}

/** Fills the gaps in a list: a missing value is the line between its nearest neighbours that have one (the nearest
 * one past either end; 0 when none has). */
function fillGaps(values) {
  return values.map((v, i) => {
    if (v != null) return v;
    let a = i - 1, b = i + 1;
    while (a >= 0 && values[a] == null) a--;
    while (b < values.length && values[b] == null) b++;
    if (a < 0 && b >= values.length) return 0;
    if (a < 0) return values[b];
    if (b >= values.length) return values[a];
    return values[a] + ((values[b] - values[a]) * (i - a)) / (b - a);
  });
}

/**
 * The Line check: yam's Turn against the singer's line (yam: "we need to compare the two lines"). After a count-in
 * (turn.from: where the singer comes in, which the clicks led yam to, on the song's own beat; turn.beat: s a click),
 * the two lines are laid start to start, from there or from yam's first note when yam came in off it, up to
 * LINE.drift apart (at most half a beat) from either, at one of LINE.metered; without one, the singer comes
 * in at one of their runs' starts within LINE.search of the lyric's time, up to LINE.slide apart, at one of
 * LINE.paces. The lay is picked by rhythm alone: the one where the most of the singer's notes find a note of yam's
 * starting near their place (in order, within LINE.leeway, nearer counting for more: `matchNotes`), whatever the
 * notes are, leaning to the plain one (LINE.plain). So a line sung in another key, or its notes in another order,
 * lands where it was sung and borrows no hits (a lay picked for the most notes hit did: 2 semitones off hit 16-24% of
 * real lines' notes, a shuffled line half). Then each of the singer's notes is judged from the start of the note of
 * yam's it was matched to, however early or late within the leeway (yam, 2026-12-16: "so when a user plays the right
 * notes but not exaclty on beat it wont count as a loss"), or where the lay puts it: right at either is a hit, both
 * places set by rhythm alone. One yam ran into the next without a new start is judged where it lies, moved as its
 * neighbours were. Judged: the singer's notes with their
 * middle inside the Opening (moved as the singer came in) and within the Turn's length of the singer's start (at pace
 * 1, so no pace can leave a note out). A hit: yam's note over the note's middle half is the singer's, any octave, both
 * read on the singer's tuning (`singerTuning`): within half a semitone of the record.
 * @param {{ t: number, midi: number, w: number }[]} sung yam's Singing (the Tracker's frames)
 * @param {{ from: number, hop: number, pitches: (number|null)[] } | null} original
 * @param {{ start: number, end: number }} span the Opening's span in the song (s)
 * @param {{ start: number, length: number, from?: number, beat?: number, tempo?: string } | null} turn yam's Turn, on
 *   the Singing's clock; after a count-in, from = the song time its start stands for, beat = s a click, tempo = where
 *   the count's tempo came from (`turnPlan`)
 * @returns {{ hit: number, total: number, notes: { start: number, end: number, note: number, hit: boolean, sung: number | null, late: number }[], line: { t: number, at: number, midi: number, cut: boolean }[], end: number, lay: { start: number, end: number, slide: number, pace: number }, yours: { start: number, end: number, note: number }[], start: { offset: number, cents: number } | null } | null}
 *   notes in song time (sung = what yam sang there, MIDI on the singer's tuning, null when nothing; late = s yam's
 *   note came after the singer's, both counted from the Turn's start at the singer's pace: after a count-in, against
 *   the click); end = song time the track has sung
 *   the last judged note (the call); lay = how the two were laid (start = song time the singer came in; slide s;
 *   pace), for the logs; line = the singer's line over the Turn for the trail (t on the Singing's clock, at in song
 *   time, in yam's octave, smoothed); yours = yam's notes in the Turn (yam's clock, on the singer's tuning), for the Points;
 *   start = the key yam started in against the singer's (`startOf`), the Points' Offset.
 *   Null: no Original or Turn, no singer's voice near the lyric's time, or fewer than NOTES notes to judge.
 */
export function readTurn(sung, original, span, turn) {
  if (!original?.pitches?.length || !turn) return null;
  const frames = sungFrames(original, span.start - LINE.search, span.end + LINE.search);
  const counted = Number.isFinite(turn.from);
  const starts = counted ? [turn.from] : runsOf(frames, original.hop).map(r => r.start).filter(t => Math.abs(t - span.start) <= LINE.search);
  const reach = counted ? Math.min(LINE.drift, (turn.beat ?? Infinity) / 2) : LINE.slide;
  // the song's own tempo in the count keeps yam's pace close to the singer's; a guessed one, or none, leaves it free
  const paces = counted && (turn.tempo ?? 'song') === 'song' ? LINE.metered : LINE.paces;
  const mine = sung.filter(f => f.t >= turn.start - reach - LINE.leeway && f.t <= turn.start + turn.length + reach + LINE.leeway);
  if (!starts.length || !mine.length) return null;
  // after a count-in, the singer's line is laid where the clicks put it or from yam's first note, whichever the rhythm
  // says: the count may end a beat or more after the bar yam counts from (which beat is the 1 isn't read), and yam then
  // sings the whole line that much off it (2026-12-16, "i did it great the 2nd time and still got a miss. why": on
  // This Love and Paranoid Android every note came 0.45-0.8 s after where it was laid, and the lay slid at most 0.35 s)
  const entry = counted ? turnStart(mine.filter(f => f.t >= turn.start - reach)) : null;
  // a count ending after the singer comes in (their pickup a beat before the bar's 1: `barAt`) has yam come in on its
  // end, the line's 1, the singer's first note already on: that's on the count, not off it (2026-12-19, How to Save a
  // Life: yam on the 1, a beat after the singer's held first note, was laid from that note, the line a beat late)
  const onGo = entry != null && turn.open - turn.start > reach && Math.abs(entry - turn.open) <= reach;
  const tuning = tuningOffset(frames); // the singer's: both lines on one grid (`singerTuning`)
  const notes = notesOf(frames, original.hop, { tuning });
  const times = mine.map(f => f.t);
  const first = x => {
    let lo = 0, hi = times.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (times[m] < x) lo = m + 1;
      else hi = m;
    }
    return lo;
  };
  const yamOver = (a, b) => {
    const over = [];
    for (let i = first(a); i < times.length && times[i] <= b; i++) over.push(mine[i].midi - tuning);
    return over.length >= 2 ? middle(over) : null;
  };
  // yam's notes (on the singer's grid, as theirs are read, more finely): where they start is the rhythm the lay is
  // picked by, and each of the singer's notes is judged on the one it's matched to
  const yours = notesOf(mine, mine[0].w ?? 1 / 60, { ...LINE.yours, tuning });
  const onsets = yours.map(n => n.start);
  const [perSlide, perPace, perStart] = counted ? LINE.plain.counted : LINE.plain.free;
  const near = counted ? LINE.lay.counted : LINE.lay.free;
  const length = span.end - span.start;
  const steps = Math.round(reach / LINE.step);
  let best = null;
  for (const c of starts) {
    const line = notes.filter(n => {
      const mid = (n.start + n.end) / 2;
      return mid >= c && mid <= c + length && mid - c <= turn.length;
    });
    if (line.length < NOTES) continue;
    const lead = line[0].start - c; // the singer's first judged note, after where they come in
    for (const pace of paces) {
      const late = entry == null ? null : entry - (turn.start + lead * pace); // their first note on yam's first
      const anchors = late != null && Math.abs(late) > reach && !onGo ? [0, late] : [0];
      for (const anchor of anchors) {
        for (let k = -steps; k <= steps; k++) {
          const slide = anchor + k * LINE.step;
          const places = line.map(n => turn.start + slide + (n.start - c) * pace);
          const score = matchNotes(places, onsets, near).weight - perSlide * Math.abs(k * LINE.step) - perPace * Math.abs(Math.log(pace)) - perStart * Math.abs(c - span.start);
          if (!best || score > best.score) best = { score, c, slide, pace, line, places };
        }
      }
    }
  }
  if (!best) return null;
  const { c, slide, pace, places } = best;
  const lay = x => turn.start + slide + (x - c) * pace;
  const { pair } = matchNotes(places, onsets, LINE.leeway);
  const shifts = fillGaps(pair.map((j, i) => (j >= 0 ? onsets[j] - places[i] : null)));
  // yam's note for each of the singer's: at the start of the note of yam's matched to it, or where the lay puts it
  const heard = best.line.map((n, i) => {
    const length = (n.end - n.start) * pace, edge = length * LINE.inset;
    const over = from => yamOver(from + edge, from + length - edge);
    return { mine: over(places[i] + shifts[i]), laid: over(places[i]) };
  });
  // yam sings with nothing to tune to, so where they start, within the semitone, is their own tuning, and every note is
  // judged from it (yam, 2026-12-16: "also the scientist now i did pretty spot on and got a 59 which is think is wrong":
  // yam started 35 cents flat of the record, then sang 53-81 flat, a semitone low on the record's own grid: 3 of 11).
  // The semitone stays the start's: a line started a semitone low still misses every note. The start is read off the
  // notes yam sang for the singer's (their matched notes), never the reading that happens to fit: on Transatlanticism
  // the fitting one put a start 62 cents sharp, a semitone high, at 42, their key, and the sharp line then passed.
  const start = startOf(best.line.map((n, i) => ({ ...n, sung: heard[i].mine ?? heard[i].laid })));
  const own = start?.tuning ?? 0; // yam's own tuning against the singer's (semitones)
  const judged = best.line.map((n, i) => {
    const { mine, laid } = heard[i];
    const right = yam => yam != null && Math.abs(((((yam - own - n.note) % 12) + 18) % 12) - 6) < 0.5;
    const sung = right(mine) || !right(laid) ? mine ?? laid : laid;
    return { ...n, hit: right(mine) || right(laid), sung, late: places[i] + shifts[i] - (turn.start + (n.start - c)) };
  });
  const hit = judged.filter(n => n.hit).length;
  const end = Math.max(...judged.map(n => n.end));
  const theirs = frames.filter(f => f.t >= c - 0.1 && f.t <= end + 0.1);
  const fold = 12 * Math.round((middle(mine.map(f => f.midi)) - middle(theirs.map(f => f.midi))) / 12);
  const line = steady(theirs.map((f, i) => ({
    t: lay(f.t),
    at: f.t,
    midi: f.midi + fold,
    cut: i > 0 && f.t - theirs[i - 1].t > original.hop * 1.5,
  })));
  // yam's notes on their own tuning, for the share on the singer's scale (`inScale`)
  const theirScale = own ? notesOf(mine, mine[0].w ?? 1 / 60, { ...LINE.yours, tuning: tuning + own }) : yours;
  return { hit, total: judged.length, notes: judged, line, end, lay: { start: c, end, slide, pace }, yours: theirScale, start };
}

/**
 * What the Reveal says, or null when there's no Original or its line can't be read clearly enough.
 * @param {{ hist: number[], tuning?: number, tonic: number, mode: string }} lock yam's Lock
 * @param {{ t: number, midi: number, w: number }[]} sung yam's Singing (the Tracker's frames)
 * @param {{ from: number, hop: number, pitches: (number|null)[] } | null} original the server's (or the demo's)
 * @param {{ start: number, end: number }} span the Opening's span in the song (s)
 * @returns {{ offset: number, nailed: boolean, key: object, lock: object, line: { t: number, at: number, midi: number, cut: boolean }[], r: number, margin: number } | null}
 *   offset = the singer's line minus yam's in semitones (−5..+6: +2 = yam sang 2 low), both on the singer's tuning
 *   (`singerTuning`: within half a semitone of the record is the same note); nailed = the Verdict (in the singer's
 *   key); lock = yam's Lock as the singer's tuning names it (a semitone from the Lock shown when the two tunings sit
 *   over half a semitone apart against A440); key = the singer's, the lock moved by the Offset; line = the singer's
 *   line for the trail: t where it fits over yam's (else from
 *   yam's start, at the singer's pace), at = its song time, folded into yam's octave so the gap between the two is
 *   the Offset, smoothed (`steady`); cut = a new stroke starts; r and margin = how clearly the notes chose that Offset (the comparison's
 *   fit, and its lead over the next shift)
 */
export function readReveal(lock, sung, original, span) {
  if (!original?.pitches?.length || !lock?.hist) return null;
  let frames = sungFrames(original, span.start - AROUND, span.end + AROUND);
  if (frames.length * original.hop < ENOUGH) frames = sungFrames(original);
  if (!frames.length) return null;
  const tuning = tuningOffset(frames);
  const theirs = histogram(frames, tuning);
  const total = theirs.reduce((sum, v) => sum + v, 0);
  if (theirs.filter(v => v >= SHARE * total).length < NOTES) return null;

  const placed = fit(sung, frames);
  const length = frames.at(-1).t - frames[0].t;
  const part = placed ? sung.filter(f => f.t >= placed.start - EDGE && f.t <= placed.start + length * placed.stretch + EDGE) : [];
  const enough = part.reduce((sum, f) => sum + f.w, 0) >= PART;
  const mine = enough ? part : sung;
  const result = compare(mine.length ? histogram(mine, tuning) : lock.hist, theirs); // yam's on the singer's grid
  if (!result || result.r < SURE.r || result.margin < SURE.margin) return null;
  const yours = transposeKey(lock, Math.round((lock.tuning ?? 0) - tuning)); // the Lock, on the singer's grid

  const { start, stretch } = placed ?? { start: sung[0]?.t ?? 0, stretch: 1 };
  const register = enough ? part : sung;
  const fold = register.length ? 12 * Math.round((middle(register.map(f => f.midi)) + result.offset - middle(frames.map(f => f.midi))) / 12) : 0;
  const o0 = frames[0].t;
  const line = steady(frames.map((f, i) => ({
    t: start + (f.t - o0) * stretch,
    at: f.t,
    midi: f.midi + fold,
    cut: i > 0 && f.t - frames[i - 1].t > original.hop * 1.5,
  })));
  return { offset: result.offset, nailed: result.offset === 0, key: transposeKey(yours, result.offset), lock: yours, line, r: result.r, margin: result.margin };
}
