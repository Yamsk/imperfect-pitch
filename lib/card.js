// The Scorecard (yam, 2026-12-16: "lets also make the scoring more clear: more colors, more bold. key vs key, then notes,
// then steps.. cleaner. lets also add more game juice / satisfactory so loss/wins feel bigger. and depending on how big
// the margin is.. so a 25/100 is diff from a 45/100. and a 75/100 is diff from a 95/100."): the call's breakdown over
// the lyric and the result, counted up a part at a time in its own colour (yam's key against the singer's, then the
// notes, then the steps), the Points climbing in the call as they go; then the call stamps in at its Grade (score.js
// `gradeOf`), as big as the Grade: a win flings confetti and flashes, the best with rays and confetti from the sides; a
// loss shakes the game and flashes red, the worst dims the Cam; each with its sting (sfx.js). The Points then fly up into
// the Score. The page's own elements, authored in index.html; the timings and the juice are data, here.
import { SCORE, gradeOf, won } from './score.js';

export const PARTS = ['key', 'line', 'steps']; // yam's order: "key vs key, then notes, then steps"
export const CARD = { lead: 0.12, part: 0.55, tally: 0.45, hold: 0.3, fly: 0.75, dim: 1.4, tick: 0.035 }; // s
const WIN = ['#ffd23f', '#3fe08f', '#66d9ff', '#ff7ad9', '#ffffff', '#ff9f1c'];
// each Grade's juice: confetti (bits from the call), sides (as many again from the bottom corners), flash (0..1), shake
// (the game's, cqw), rays (behind the call), dim (the Cam, a moment)
export const JUICE = {
  perfect: { confetti: 170, sides: true, flash: 0.55, shake: 0, rays: true, colors: WIN },
  great: { confetti: 95, flash: 0.38, shake: 0, colors: WIN.slice(0, 5) },
  good: { confetti: 40, flash: 0.22, shake: 0, colors: ['#49d6b5', '#3fe08f', '#ffffff'] },
  close: { confetti: 0, flash: 0.2, shake: 0.7 },
  missed: { confetti: 0, flash: 0.32, shake: 1.4 },
  way: { confetti: 0, flash: 0.5, shake: 2.4, dim: true },
};
export const CALLED = { hit: 'great', miss: 'missed' }; // yam's own call (Y / N): no Points, so these Grades' juice

/**
 * A win's confetti colours: the Grade's own, or the look's (style.css `--confetti`, a list: Candy's, Device's) as many
 * as the Grade has, so a smaller win stays the plainer.
 * @param {{ colors: string[] }} juice @param {string} [look] the look's `--confetti`, '' for none
 */
export function confettiOf(juice, look = '') {
  const own = look.split(/[\s,]+/).filter(Boolean);
  return own.length ? own.slice(0, juice.colors.length) : juice.colors;
}

/**
 * When each part counts up and when the call stamps, s from the call, in yam's order: a part every CARD.part s, the
 * stamp CARD.hold s after the last has counted up.
 * @param {{ part: string, n: number, of: number }[]} parts
 */
export function beats(parts) {
  const timed = parts.map((p, i) => ({ ...p, at: CARD.lead + i * CARD.part }));
  return { parts: timed, stamp: timed.length ? timed.at(-1).at + CARD.tally + CARD.hold : 0 };
}

const kick = (el, cls) => {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
};

export class Scorecard {
  /**
   * @param {object} o
   * @param {HTMLElement} o.card the Scorecard @param {HTMLElement} o.game the game's screen (it shakes)
   * @param {HTMLElement} o.stage @param {HTMLElement} o.flash over the stage @param {HTMLElement} o.score the Score in the bar
   * @param {import('./burst.js').Burst} o.burst @param {import('./sfx.js').Sfx} o.sfx @param {object} o.text TEXT
   */
  constructor({ card, game, stage, flash, score, burst, sfx, text }) {
    Object.assign(this, { card, game, stage, flash, score, burst, sfx, text });
    this.parts = Object.fromEntries(PARTS.map(part => [part, card.querySelector(`.part[data-part='${part}']`)]));
    for (const part of PARTS) {
      this.parts[part].querySelector('.name').textContent = text.parts[part];
      this.parts[part].querySelector('.pts i').textContent = text.partOf(SCORE[part]);
    }
    this.call = card.querySelector('.call');
    this.word = card.querySelector('.call .word');
    this.total = card.querySelector('.call .total');
    this.yours = card.querySelector('.yours b');
    this.theirs = card.querySelector('.theirs b');
    this.apart = card.querySelector('.apart');
    this.token = null;
    this.t0 = 0;
    this.timers = [];
    this.landing = null;
  }

  /**
   * The Line check's call: the parts count up one by one, the Points climbing in the call, then the call stamps at its
   * Grade and the Points fly into the Score (`onScore` as they land). `called`: yam called it first (true or false):
   * that call stands, so the parts count up under it, with no second stamp.
   * @param {{ yours: string, theirs: string, apart: number | null, points: { key: number, line: number, steps: number, total: number }, tonic?: number, called?: boolean | null, onScore?: () => void }} o
   *   yours, theirs = the keys' names; apart = semitones yam started from the singer's key (+ low), null: unknown
   * @returns {Promise<void>} settles once it's stamped (or cleared first)
   */
  async show({ yours, theirs, apart, points, tonic = 0, called = null, onScore }) {
    const token = this.begin();
    this.landing = onScore ?? null;
    this.yours.textContent = yours;
    this.theirs.textContent = theirs;
    const n = Math.abs(apart ?? 0);
    this.apart.textContent = apart == null ? '' : n ? this.text.apart(n, apart > 0 ? this.text.low : this.text.high) : this.text.spotOn;
    this.apart.dataset.far = apart == null ? '' : n === 0 ? 'spot' : n === 1 ? 'near' : 'far';
    this.game.classList.add('called');
    this.call.classList.add('in');
    if (called == null) this.total.textContent = '0';
    const plan = beats(PARTS.map(part => ({ part, n: points[part], of: SCORE[part] })));
    let sum = 0;
    for (const p of plan.parts) {
      if (!(await this.at(p.at, token))) return;
      this.parts[p.part].classList.add('in');
      this.count(this.parts[p.part], p, sum, token);
      sum += p.n;
    }
    if (!(await this.at(plan.stamp, token))) return;
    this.total.textContent = String(points.total);
    if (called == null) this.stamp(gradeOf(points.total), tonic);
    this.fly(`+${points.total}`, token);
  }

  /** yam's own call (Y / N), with no Points yet: stamped at once. */
  callBy(nailed, tonic = 0) {
    this.begin();
    this.game.classList.add('called');
    this.call.classList.add('in');
    this.total.textContent = '';
    this.stamp(nailed ? CALLED.hit : CALLED.miss, tonic, nailed ? this.text.hit : this.text.miss);
  }

  /** Back to nothing: the card goes, a Score still flying lands, the confetti's gone. */
  clear() {
    this.begin();
    this.land();
    this.game.classList.remove('called', 'quake');
    this.stage.classList.remove('dim');
    this.call.classList.remove('in', 'stamp');
    delete this.call.dataset.grade;
    this.word.textContent = '';
    this.total.textContent = '';
    for (const el of Object.values(this.parts)) {
      el.classList.remove('in', 'full', 'zero');
      el.querySelector('.pts b').textContent = '0';
      el.style.setProperty('--f', '0');
    }
    for (const el of this.stage.querySelectorAll('.fly')) el.remove();
    this.burst.clear();
  }

  // ---- the beats ----

  begin() {
    this.timers.forEach(clearTimeout);
    this.timers = [];
    this.t0 = performance.now();
    return (this.token = {});
  }

  /** Settles true at `s` s after the start, false if it was cleared (or begun again) first. */
  at(s, token) {
    return new Promise(resolve => {
      this.timers.push(setTimeout(() => resolve(this.token === token), Math.max(0, this.t0 + s * 1000 - performance.now())));
    });
  }

  /** A part counting up to its points over CARD.tally s (eased), ticking as it goes, the call's Points with it. */
  count(el, { n, of }, before, token) {
    const shown = el.querySelector('.pts b');
    const t0 = performance.now();
    let last = -1, ticked = 0;
    const frame = now => {
      if (this.token !== token) return;
      const k = Math.min(1, (now - t0) / (CARD.tally * 1000));
      const v = Math.round(n * (1 - (1 - k) ** 3));
      if (v !== last) {
        last = v;
        shown.textContent = String(v);
        this.total.textContent = String(before + v);
        el.style.setProperty('--f', (of ? v / of : 0).toFixed(3));
        if (v > 0 && now - ticked > CARD.tick * 1000) {
          this.sfx.tick(of ? v / of : 0);
          ticked = now;
        }
      }
      if (k < 1) return requestAnimationFrame(frame);
      if (n >= of) kick(el, 'full');
      else if (n === 0) kick(el, 'zero');
    };
    requestAnimationFrame(frame);
  }

  /** The call stamps in at its Grade, with the Grade's juice and sting. */
  stamp(grade, tonic, word = this.text.grades[grade]) {
    const juice = JUICE[grade];
    this.word.textContent = word;
    this.call.dataset.grade = grade;
    kick(this.call, 'stamp');
    this.flash.dataset.grade = grade;
    this.flash.classList.toggle('loss', !won(grade));
    this.flash.style.setProperty('--flash', String(juice.flash));
    kick(this.flash, 'lit');
    if (juice.shake) {
      this.game.style.setProperty('--quake', `${juice.shake}cqw`);
      kick(this.game, 'quake');
    }
    if (juice.dim) {
      this.stage.classList.add('dim');
      this.timers.push(setTimeout(() => this.stage.classList.remove('dim'), CARD.dim * 1000));
    }
    if (juice.confetti) {
      const { x, y } = this.spot(this.call);
      const colors = confettiOf(juice, getComputedStyle(this.stage).getPropertyValue('--confetti'));
      this.burst.fire(juice.confetti, { x, y, colors });
      if (juice.sides) {
        for (const [sx, tilt] of [[0.03, 0.42], [0.97, -0.42]]) {
          this.burst.fire(Math.round(juice.confetti / 2), { x: sx, y: 1, angle: -Math.PI / 2 + tilt, spread: 0.3, power: 1.35, colors });
        }
      }
    }
    this.sfx.sting(grade, tonic);
  }

  /** The Points flying from the call up into the Score; the Score takes them as they land. */
  fly(text, token) {
    const stage = this.stage.getBoundingClientRect(), from = this.call.getBoundingClientRect(), to = this.score.getBoundingClientRect();
    const el = Object.assign(document.createElement('div'), { className: 'fly', textContent: text });
    const x = from.left + from.width / 2 - stage.left, y = from.top + from.height / 2 - stage.top;
    Object.assign(el.style, { left: `${x}px`, top: `${y}px` });
    this.stage.append(el);
    const dx = to.left + to.width / 2 - stage.left - x, dy = to.top + to.height / 2 - stage.top - y;
    const flight = el.animate([
      { transform: 'translate(-50%, -50%) scale(0.6)', opacity: 0 },
      { transform: 'translate(-50%, -160%) scale(1.3)', opacity: 1, offset: 0.3 },
      { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.5)`, opacity: 0.85 },
    ], { duration: CARD.fly * 1000, easing: 'cubic-bezier(0.55, 0, 0.75, 0.2)', fill: 'forwards' });
    flight.finished.then(() => {
      el.remove();
      if (this.token === token) this.land();
    }, () => el.remove());
  }

  /** The Points into the Score, once (the Score's own render bumps it). */
  land() {
    const onScore = this.landing;
    this.landing = null;
    onScore?.(); // the app's Score bumps as it takes them
  }

  /** An element's middle, as shares of the stage. */
  spot(el) {
    const r = el.getBoundingClientRect(), s = this.stage.getBoundingClientRect();
    return { x: (r.left + r.width / 2 - s.left) / s.width, y: (r.top + r.height / 2 - s.top) / s.height };
  }
}
