// The Progress bar (yam, 2026-12-16: "also can we add a progress bar whenever loading occurs?"): how far along a wait
// is, under what's being waited for (Picking a song…, Finding the beat…, a Playlist looked up on YouTube Music).
// Timed, not read off the work (the server's work is one long step, the vocal split, that says nothing of how far it
// is): each kind of wait fills by how long it took the last times in this browser (the middle of its last
// PROGRESS.keep; WAITS until there are some), from when its work started (a pick or a lookup begun ahead shows how far
// along it already is), PROGRESS.at by then and on toward PROGRESS.hold after, never full until it's over; then it
// fills and goes. A wait over within PROGRESS.show never shows one.

export const PROGRESS = {
  at: 0.8,     // full by the time the wait usually takes
  hold: 0.95,  // as full as it gets before it's over
  keep: 9,     // waits remembered per kind
  show: 250,   // ms before a wait shows its bar
  out: 320,    // ms a full bar stays before it goes
};

/** ms each kind of wait takes before any is learnt (2026-12-16: an Original ~5-6 s with its song's pull, a Playlist's
 * search ~3 s, a pick ~4 s with its song's pull and lyrics). */
export const WAITS = { pick: 4000, original: 6000, playlist: 3000 };

/** How full a bar is `elapsed` ms into a wait expected to take `expected` ms: PROGRESS.at by then, on toward
 * PROGRESS.hold after (a wait twice as long as usual sits at ~0.89). */
export function fill(elapsed, expected) {
  if (!(expected > 0)) return 0;
  const x = Math.max(0, elapsed) / expected;
  return x <= 1 ? PROGRESS.at * x : PROGRESS.at + (PROGRESS.hold - PROGRESS.at) * (1 - Math.exp(-(x - 1)));
}

const usable = ms => typeof ms === 'number' && ms > 0 && Number.isFinite(ms);

/** How long each kind of wait takes, learnt: the middle of its last PROGRESS.keep (one slow one doesn't move it). */
export class Waits {
  /** @param {Record<string, number[]>} [learnt] as stored (`toJSON`) @param {Record<string, number>} [seeds] */
  constructor(learnt = {}, seeds = WAITS) {
    this.seeds = seeds;
    this.learnt = {};
    for (const [kind, list] of Object.entries(learnt ?? {})) {
      if (Array.isArray(list)) this.learnt[kind] = list.filter(usable).slice(-PROGRESS.keep);
    }
  }

  /** ms this kind of wait is expected to take. */
  expected(kind) {
    const list = this.learnt[kind];
    if (!list?.length) return this.seeds[kind] ?? WAITS.pick;
    const sorted = [...list].sort((a, b) => a - b);
    return sorted[sorted.length >> 1];
  }

  /** One that took `ms`; false (not kept) when that's no time. */
  took(kind, ms) {
    if (!usable(ms)) return false;
    this.learnt[kind] = [...(this.learnt[kind] ?? []), Math.round(ms)].slice(-PROGRESS.keep);
    return true;
  }

  toJSON() {
    return this.learnt;
  }
}

/**
 * A Progress bar on the page: an element whose `--done` (0-1) the stylesheet draws, brought in by its `shown` class,
 * popped full by `done`. The clock and the frames are passed in, so Node tests it.
 */
export class Bar {
  constructor(el, { now = () => performance.now(), frame = cb => requestAnimationFrame(cb), later = (cb, ms) => setTimeout(cb, ms) } = {}) {
    Object.assign(this, { el, now, frame, later });
    this.run = null;
  }

  /** A wait expected to take `expected` ms from `since` (when its work started, on `now`'s clock): filled each frame,
   * shown once it's lasted PROGRESS.show. Returns the wait, for `done` and `stop`: a wait that ends after another
   * began (a Skip mid-lookup, then the next song's) leaves the other's bar alone. */
  wait(expected, since = this.now()) {
    const run = (this.run = { from: this.now() });
    this.el.classList.remove('done');
    const step = () => {
      if (this.run !== run) return;
      const t = this.now();
      this.el.style.setProperty('--done', fill(t - since, expected).toFixed(4));
      if (t - run.from >= PROGRESS.show) this.el.classList.add('shown');
      this.frame(step);
    };
    step();
    return run;
  }

  /** The wait's over: a bar on screen fills and goes, one never shown stays out. */
  done(run = this.run) {
    if (!run || run !== this.run) return;
    this.run = null;
    if (!this.el.classList.contains('shown')) return;
    this.el.style.setProperty('--done', '1');
    this.el.classList.add('done');
    this.later(() => {
      if (!this.run) this.el.classList.remove('shown', 'done'); // unless another wait began meanwhile
    }, PROGRESS.out);
  }

  /** The wait's no use any more (moved on): out at once. */
  stop(run = this.run) {
    if (run !== this.run) return;
    this.run = null;
    this.el.classList.remove('shown', 'done');
  }
}
