// Looking ahead (yam, 2026-12-16: "the beat isnt so fast.. still takes around 6 seconds.. lets do as much cacheing for
// the upcmoming songs as we can"): the Originals of the Guesses picked ahead are looked up while yam plays, one at a
// time, so the one on screen never waits behind more than one.

/**
 * Tasks run `max` at a time, in order; one pushed `first` (or hurried) goes before the ones waiting. One at a time for
 * the Original lookups: each pulls up to three uploads from YouTube at once, and several lookups at once got more 403s
 * and split the CPU between their vocal splits.
 */
export class Queue {
  constructor(max = 1) {
    this.max = max;
    this.running = 0;
    this.waiting = [];
  }

  /**
   * Runs task() once a slot is free; resolves (or rejects) as it does.
   * @param {() => any} task @param {{ first?: boolean, key?: any }} [o] key: what `hurry` finds it by
   */
  push(task, { first = false, key } = {}) {
    return new Promise((resolve, reject) => {
      const job = { task, resolve, reject, key };
      if (first) this.waiting.unshift(job);
      else this.waiting.push(job);
      this.pump();
    });
  }

  /** The waiting task with this key, to the front (its Guess is on screen now). */
  hurry(key) {
    const i = this.waiting.findIndex(job => job.key === key);
    if (i > 0) this.waiting.unshift(...this.waiting.splice(i, 1));
  }

  pump() {
    while (this.running < this.max && this.waiting.length) {
      const job = this.waiting.shift();
      this.running++;
      Promise.resolve()
        .then(job.task)
        .then(job.resolve, job.reject)
        .finally(() => {
          this.running--;
          this.pump();
        });
    }
  }
}
