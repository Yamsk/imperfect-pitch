// The Levels (yam, 2026-12-20: "ok lets do some gamification. i want a short ftue where we explain how the game works.
// then lets do a couple of levels where we score how the player does, in order to pass to the next it needs to
// complete above certain score. each level is new songs. lets do super popular songs/hymns that everyone knows. lets
// try first the FTUE + 1 level(5 songs each level lets say)"; the plan pitched that day, then "good go"): each Level a
// few songs everyone knows, played in order, one take a song; its Score their Points, and its pass mark opens the next.
// Each song's line is pinned to the span its Original was read at in the Store, so nothing is read again for it and
// the phone plays it with the Mac off. The Tips (the first-time how-to) run on the first song anyone plays.
import { SCORE } from './score.js';
import { spanKey } from './store.js';

/**
 * The Levels, in order: each song by its video and the span of its line (`spanKey`'s form: the Store's Original there).
 * Level 1 (yam's pick of the plan, 2026-12-20): classics already read, each with a clear beat and played in YouTube's
 * player, the easiest lines first. Its pass mark: 5 of yam's own 172 stored Turns at random reach 150 77% of the time,
 * 200 59%, 250 36% (a wrong key scores under 30 on most), so 150 for a first level. A Level's name is text.js's.
 */
export const LEVELS = [
  {
    id: 1,
    pass: 150,
    songs: [
      { video: 'xUNqsfFUwhY', span: '15.05-18.77' }, // Here Comes the Sun: its title line (the Tips run on it)
      { video: 'oE56g61mW44', span: '7.42-10.93' }, // Isn't She Lovely: its title line
      { video: '-SaUrDhp034', span: '15.30-19.23' }, // Every Breath You Take: its title line
      { video: 'Efa6BAWPm9o', span: '14.53-20.67' }, // Losing My Religion: its first line
      { video: 'NrgmdOz227I', span: '3.42-13.42' }, // Yesterday: its first two lines, the longest, last
    ],
  },
];

/**
 * When Retry works in a Level: while yam sings (and at a Lock before the song plays), never once the song has played,
 * or a second take would copy the singer just heard (the plan: "Retry works while you sing; once the song plays, the
 * take counts").
 */
export const LEVEL_RETRY = ['listening', 'locked'];

/** How far a line's LRCLIB time may sit from its span's start and still be that line (s). */
export const LINE_SLACK = 0.5;

/** The Level by its id, or null. */
export const levelOf = id => LEVELS.find(l => l.id === id) ?? null;

/** The most a Level can score: its songs' Points at full. */
export const levelMax = level => level.songs.length * (SCORE.key + SCORE.line + SCORE.steps);

/** A span from its key ('15.05-18.77'). */
export function spanOf(key) {
  const [start, end] = String(key).split('-').map(Number);
  return { start, end };
}

/**
 * A Level song's line in its lyrics: the sung line nearest its span's start, within LINE_SLACK (LRCLIB's version of the
 * words the Store keeps, whose times the span was read at), with that span; null when none is near.
 * @param {{ time: number, text: string }[]} lines the song's timed lines (`parseLrc`)
 * @param {string} key the song's span (`spanKey`'s form)
 * @returns {{ time: number, text: string, index: number, span: { start: number, end: number } } | null}
 */
export function levelLine(lines, key) {
  const span = spanOf(key);
  let best = -1;
  lines.forEach((line, i) => {
    if (!/\p{L}/u.test(line.text) || Math.abs(line.time - span.start) > LINE_SLACK) return;
    if (best < 0 || Math.abs(line.time - span.start) < Math.abs(lines[best].time - span.start)) best = i;
  });
  if (best < 0) return null;
  if (spanKey(span) !== key) return null; // a key that isn't one of the Store's
  return { ...lines[best], index: best, span };
}

/** A Level's Score: its songs' Points so far (a song skipped, or with no call, 0). */
export const levelTotal = points => points.reduce((sum, p) => sum + (Number.isFinite(p) ? p : 0), 0);

/** Whether a Score passes the Level. */
export const passes = (level, total) => total >= level.pass;

/** Whether a Level can be played: the first always, any other once the one before it was passed. */
export function isOpen(id, kept = {}, levels = LEVELS) {
  const at = levels.findIndex(l => l.id === id);
  return at === 0 || (at > 0 && !!kept[levels[at - 1].id]?.passed);
}

/**
 * The Levels kept (per browser) with this run's Score in: its best, and passed once it ever passed.
 * @param {Record<string, { best: number, passed: boolean }>} kept
 * @returns {Record<string, { best: number, passed: boolean }>} a new object
 */
export function keepRun(kept, level, total) {
  const was = kept[level.id] ?? { best: 0, passed: false };
  return { ...kept, [level.id]: { best: Math.max(was.best ?? 0, total), passed: !!was.passed || passes(level, total) } };
}

/** The Level to play next: the first open one not passed yet, else the last open one. */
export function levelNow(kept = {}, levels = LEVELS) {
  const open = levels.filter(l => isOpen(l.id, kept, levels));
  return open.find(l => !kept[l.id]?.passed) ?? open.at(-1);
}

/**
 * The Tips (the first-time how-to, on the first song played): one at a time, in this order, each on the thing it's
 * about: the line (on screen with Ready), Ready, then the Scorecard once it's stamped. A tap on a Tip goes on to the
 * next; Ready's press goes past the first two.
 */
export const TIPS = ['line', 'ready', 'card'];

/**
 * The Tip on screen: `step` = the next Tip to show (TIPS' index; null: off, TIPS.length: all seen), in the phase it's
 * for (`stamped`: the Scorecard has stamped its call), never while the Level's goal is up.
 * @returns {string | null} a TIPS name
 */
export function tipAt({ step, phase, stamped = false, goal = false }) {
  if (step == null || goal) return null;
  const tip = TIPS[step];
  if (tip === 'line' || tip === 'ready') return phase === 'ready' ? tip : null;
  if (tip === 'card') return phase === 'judged' && stamped ? tip : null;
  return null;
}
