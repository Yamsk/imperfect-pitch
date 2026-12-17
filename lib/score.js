// A Whole line Turn's Points, out of 100; the Game's Score in Whole line is their sum (yam, 2026-12-16: "lets give a
// score as well. ... the scoring should be a big chunk for the key. if the person got the key(starting note) right and
// is singing in the right scale.. thats the biggest chunk. next up should be the excat line melody. also the distance
// in melody(so if he sang the wrong key but the distances were right.. it should get somewhat points)").
import { pitchClass, scaleOf } from './key.js';

/**
 * The three parts' points, in yam's order: key = the singer's key (Offset 0) × the share of yam's singing on the
 * singer's scale; line = the share of the singer's held time on notes yam hit (the Line check's); steps = the share of
 * the singer's steps from note to note yam sang the same size, in whatever key, each weighed as its shorter note.
 * Notes and steps weigh as long as the singer holds them (yam, 2026-12-16: "also yellow submarine i think was good on
 * my part, why did i score 64?": Ringo's quick slides up into "town", 0.13 s each, counted as much as the 1.3 s note
 * yam held right, and broke every step round them). step = how far (semitones) one may be off and
 * count: both its notes' wobble is in it, so a little over a single note's half semitone. pass = the Points for Nailed
 * it: the Points make the Whole line call (yam, 2026-12-16: "also bug, where i have missed with a 86 score??": 2 + 2
 * = 5, the key right and 4 of 6 notes, called Missed by the notes alone); a wrong key never gets there.
 */
export const SCORE = { key: 50, line: 30, steps: 20, step: 0.7, pass: 70 };

/**
 * How big the call is: the Grade (yam, 2026-12-16: "lets also add more game juice / satisfactory so loss/wins feel
 * bigger. and depending on how big the margin is.. so a 25/100 is diff from a 45/100. and a 75/100 is diff from a
 * 95/100."), from how far the Points sit past SCORE.pass or short of it, the biggest first. A win's Grades start at the
 * pass and a loss's under it, so the Grade and the call never disagree.
 */
export const GRADES = [
  { grade: 'perfect', margin: 25 }, // 95 and up
  { grade: 'great', margin: 15 }, // 85..94
  { grade: 'good', margin: 0 }, // 70..84: Nailed it, just
  { grade: 'close', margin: -15 }, // 55..69
  { grade: 'missed', margin: -35 }, // 35..54
  { grade: 'way', margin: -Infinity }, // under 35: way off
];

/** A Turn's Grade, from its Points. */
export const gradeOf = total => GRADES.find(g => total - SCORE.pass >= g.margin).grade;

/** Whether a Grade is a win's. */
export const won = grade => GRADES.find(g => g.grade === grade).margin >= 0;

/** A difference in semitones, octaves out: -6..6. */
const fold = x => ((((x % 12) + 18) % 12) - 6);

/**
 * The share of yam's notes (by length) on the singer's scale: the key's, and any note the singer sings off it
 * (a melody's own sharp or flat is the song's, not a slip).
 * @param {{ start: number, end: number, note: number }[]} yours yam's notes, yam's tuning out
 * @param {{ tonic: number, mode: string } | null} key the singer's key (null: the singer's notes alone)
 * @param {{ note: number }[]} notes the singer's notes in the line
 */
export function inScale(yours, key, notes = []) {
  const allowed = new Set([...(key ? scaleOf(key.tonic, key.mode) : []), ...notes.map(n => pitchClass(n.note))]);
  let on = 0, all = 0;
  for (const n of yours) {
    const length = n.end - n.start;
    all += length;
    if (allowed.has(pitchClass(n.note))) on += length;
  }
  return all ? on / all : 0;
}

/** How long the singer holds a note (s). */
const held = n => Math.max(0, n.end - n.start);

/**
 * The singer's notes yam hit: how many, and the share of the singer's held time they make (a quick slide counts for
 * as little as it lasts).
 * @param {{ start: number, end: number, hit: boolean }[]} notes the Line check's
 * @returns {{ hit: number, total: number, share: number }}
 */
export function lineOf(notes) {
  let all = 0, on = 0, hit = 0;
  for (const n of notes) {
    all += held(n);
    if (n.hit) {
      hit++;
      on += held(n);
    }
  }
  return { hit, total: notes.length, share: all ? on / all : 0 };
}

/**
 * How many of the singer's steps from note to note yam sang the same size (octaves out), in any key: the melody's
 * shape, each step weighed as its shorter note (a slide's step for as little as the slide lasts). A note yam didn't
 * sing breaks the steps on both sides of it.
 * @param {{ start: number, end: number, note: number, sung: number | null }[]} notes the Line check's, in order (sung:
 *   yam's note there)
 * @returns {{ right: number, of: number, share: number }} share = the right steps' weight of all of them
 */
export function stepsOf(notes) {
  let right = 0, all = 0, on = 0;
  for (let i = 1; i < notes.length; i++) {
    const a = notes[i - 1], b = notes[i], weight = Math.min(held(a), held(b));
    all += weight;
    if (a.sung != null && b.sung != null && Math.abs(fold(b.sung - a.sung - (b.note - a.note))) < SCORE.step) {
      right++;
      on += weight;
    }
  }
  return { right, of: Math.max(0, notes.length - 1), share: all ? on / all : 0 };
}

/**
 * A Turn's points: each part a whole number, the total their sum, and the call it makes.
 * @param {{ offset: number | null, scale: number, notes: object[] }} o offset = the key yam started in against the
 *   singer's (semitones; the Line check's `start`; null: none of the notes sung); scale = `inScale`; notes = the Line
 *   check's (`readTurn`: each with its hit and yam's note there)
 * @returns {{ key: number, line: number, steps: number, total: number, nailed: boolean }} nailed = the call
 */
export function scoreTurn({ offset, scale, notes }) {
  const key = Math.round(offset === 0 ? SCORE.key * scale : 0);
  const line = Math.round(SCORE.line * lineOf(notes).share);
  const shape = Math.round(SCORE.steps * stepsOf(notes).share);
  const total = key + line + shape;
  return { key, line, steps: shape, total, nailed: total >= SCORE.pass };
}
