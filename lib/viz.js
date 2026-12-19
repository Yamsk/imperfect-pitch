// How the singing looks: the pitch trail (a line scrolling over the note grid, a tuner's history; at the Reveal
// the singer's own line over it, as the track sings it) and a one-octave piano that fills with the notes sung, then shows the
// locked key's scale.

import { PITCH_NAMES, pitchClass, spelling } from './key.js';

const SPAN = 12;   // semitones from the trail's bottom to its top while singing
// The Reveal's height, fitted to both lines whole (`fitView`): pad = semitones past the highest and the lowest, least =
// semitones in all at the closest (one held note), blip = s a stroke lasts at least to count (shorter: a stray frame).
export const FIT = { least: 3, pad: 0.5, width: 1.1, blip: 0.1 };
const WINDOW = 6;  // seconds of history across it
const HEAD = 0.8;  // where "now" sits across the width (the right edge stays clear of the app buttons in a reel)
const JUMP = 4;    // a jump bigger than this (semitones) starts a new stroke
const GAP = 0.1;   // s without a frame that ends a stroke too (frames stored without their silences)
const KEEP = 30;     // s of points kept, so the Reveal can show a long Singing's last 30 s
const REFRAME = 0.6; // s the view takes to fit the singer's line at the Reveal
const MIN_VIEW = 4;  // s: the Reveal's view is never narrower
const MARK_IN = 0.08; // s a judged note takes to turn green or red (the Line check)
const POP = 0.12;     // s its stroke's pop takes to settle (it starts 1.9 times as thick)

const smooth = k => k * k * (3 - 2 * k);

const rgba = (hex, a) => {
  const n = parseInt(hex.replace('#', ''), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

/**
 * The chart's colours, the look's (style.css: each look sets them; app.js `applyTheme` has them read again): yours while
 * singing (`--listen`) and once the key's locked (`--you`), the key's notes (`--lock`, its names `--chart-key`), the
 * singer's line (`--singer`), the Line check's (`--hit`, `--miss`), a natural's row and a sharp's (`--chart-line`,
 * `--chart-faint`), the names (`--chart-label`), the sung note's dot (`--chart-head`), the glow (`--chart-glow`, 0 = none)
 * and the letters (`--chart-font`). The fallbacks are the page as it was (Classic).
 */
export function chartColors(el, read = name => getComputedStyle(el).getPropertyValue(name).trim()) {
  const get = (name, fallback) => read(name) || fallback;
  const glow = Number(get('--chart-glow', '1'));
  return {
    listen: get('--listen', '#66d9ff'),
    lock: get('--lock', '#ffcf5c'),
    you: get('--you', get('--lock', '#ffcf5c')),
    keyLabel: get('--chart-key', get('--lock', '#ffcf5c')),
    singer: get('--singer', '#ffffff'),
    hit: get('--hit', '#3fe08f'),
    miss: get('--miss', '#ff5c74'),
    line: get('--chart-line', 'rgba(255,255,255,0.09)'),
    faint: get('--chart-faint', 'rgba(255,255,255,0.04)'),
    label: get('--chart-label', 'rgba(255,255,255,0.42)'),
    head: get('--chart-head', '#ffffff'),
    glow: Number.isFinite(glow) ? glow : 1,
    font: get('--chart-font', "'Bricolage Grotesque', system-ui, sans-serif"),
  };
}

/** A line's strokes as the trail draws them: a new one at a gap (no pitch, a cut, GAP s) or a jump of JUMP or more. */
function strokes(points) {
  const all = [];
  let prev = null;
  for (const p of points) {
    if (p.midi == null) {
      prev = null;
      continue;
    }
    if (!prev || p.cut || p.t - prev.t > GAP || Math.abs(p.midi - prev.midi) >= JUMP) all.push([]);
    all.at(-1).push(p);
    prev = p;
  }
  return all;
}

/**
 * What the Reveal shows: the singer's line across the width (FIT.width of it, MIN_VIEW s at least), and top to bottom
 * both lines whole, zoomed in all the way (yam, 2026-12-16: "lets also make sure to focus on where the melody is in the chart. so its zoomed in all the way as long as bot hthe lines on the vertical axis are in the "picture"."): from the lowest note of either line to the highest, as far across as the chart shows,
 * FIT.pad semitones past them, FIT.least at the closest. Only a stroke under FIT.blip s (a stray frame or two) is left
 * out; a stretch of a line read an octave off widens it. It was the middle 90% of the notes, 7 to 14 semitones: on
 * yam's 127 stored Turns, part of the singer's line was out of the picture on 52, part of theirs on 53.
 * @param {{ t: number, midi: number, cut?: boolean }[]} original the singer's line (trail time)
 * @param {{ t: number, midi: number | null }[]} points yam's
 * @returns {{ from: number, to: number, center: number, span: number }} from..to = s across, center = the middle note,
 *   span = semitones from bottom to top
 */
export function fitView(original, points) {
  const first = original[0].t, last = original.at(-1).t;
  const across = Math.max(MIN_VIEW, (last - first) * FIT.width), from = (first + last) / 2 - across / 2;
  const seen = points.filter(p => p.t >= from && p.t <= from + across / HEAD); // as far across as the chart shows (`draw`)
  const lines = [...strokes(original), ...strokes(seen)];
  const held = lines.filter(s => s.at(-1).t - s[0].t >= FIT.blip);
  const pitches = (held.length ? held : lines).flat().map(p => p.midi);
  let low = Infinity, high = -Infinity;
  for (const m of pitches) [low, high] = [Math.min(low, m), Math.max(high, m)];
  return { from, to: from + across, center: (low + high) / 2, span: Math.max(FIT.least, high - low + 2 * FIT.pad) };
}

export class Trail {
  constructor(canvas) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.colors = null;
    this.clear();
  }

  clear() {
    this.points = [];
    this.center = null;
    this.key = null;
    this.frozen = null;
    this.original = null;
    this.notes = null;
    this.revealAt = 0;
    this.view = null;
  }

  push(t, midi) {
    this.points.push({ t, midi });
    while (this.points.length && this.points[0].t < t - KEEP) this.points.shift();
    if (midi != null) this.center = this.center == null ? midi : this.center + (midi - this.center) * 0.03;
  }

  /** Stops the scroll and lays the key's scale over the grid. */
  lock(key) {
    this.key = key;
    this.frozen = this.points.at(-1)?.t ?? null;
  }

  /**
   * Lays the singer's line over the frozen singing: the view eases to fit it (`fitView`: zoomed to both lines' notes), and
   * each point shows once the track reaches it. `at` = now (s, the draw clock).
   * @param {{ t: number, at: number, midi: number, cut: boolean }[]} points t in trail time, at in song time, in
   *   yam's octave (reveal.js `readReveal`)
   * @param {{ start: number, end: number, hit: boolean }[] | null} [notes] the Line check's notes (song time): each
   *   one's stretch of the line turns green (hit) or red once the track has sung it
   */
  reveal(points, at, notes = null) {
    this.original = points.length ? points : null;
    this.notes = this.original && notes?.length ? notes : null;
    this.revealAt = at;
    this.view = null;
    if (!this.original) return;
    this.view = fitView(this.original, this.points);
  }

  /** @param {number} time s, the draw clock @param {number|null} song s into the track while it plays */
  draw(time, song = null) {
    const { canvas, g } = this;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    this.colors ??= chartColors(canvas);
    // The view: WINDOW s up to now, now at HEAD; at the Reveal it eases to fit the singer's line.
    const now = this.frozen ?? time;
    let from = now - WINDOW, to = now, center = this.center ?? 62, span = SPAN;
    if (this.view) {
      const k = smooth(Math.min(1, Math.max(0, (time - this.revealAt) / REFRAME)));
      from += (this.view.from - from) * k;
      to += (this.view.to - to) * k;
      center += (this.view.center - center) * k;
      span += (this.view.span - span) * k;
    }
    const row = h / span;
    const y = m => h / 2 - (m - center) * row;
    const x = t => ((t - from) / (to - from)) * w * HEAD;
    const names = this.key ? spelling(this.key) : PITCH_NAMES;
    const scale = this.key ? new Set(this.key.scale) : null;
    g.clearRect(0, 0, w, h);

    // The note grid: naturals brighter; once locked, the key's notes in gold and its tonic strongest.
    const c = this.colors;
    g.font = `700 ${Math.round(row * 0.6)}px ${c.font}`;
    g.textBaseline = 'middle';
    for (let m = Math.floor(center - span / 2) - 1; m <= Math.ceil(center + span / 2) + 1; m++) {
      const pc = pitchClass(m);
      const natural = PITCH_NAMES[pc].length === 1;
      const inKey = scale?.has(pc);
      const tonic = this.key?.tonic === pc;
      const yy = Math.round(y(m)) + 0.5;
      g.strokeStyle = tonic ? rgba(c.lock, 0.85) : inKey ? rgba(c.lock, 0.28) : natural ? c.line : c.faint;
      g.lineWidth = (tonic ? 2 : 1) * dpr;
      g.beginPath();
      g.moveTo(row * 1.7, yy);
      g.lineTo(w, yy);
      g.stroke();
      if (scale ? inKey : natural) {
        g.fillStyle = scale ? c.keyLabel : c.label;
        g.fillText(names[pc], row * 0.35, yy);
      }
    }

    // The trail itself, a stroke per phrase.
    const color = this.key ? c.you : c.listen;
    g.lineWidth = Math.max(3, row * 0.3);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.strokeStyle = color;
    g.shadowColor = color;
    g.shadowBlur = row * 0.8 * c.glow;
    g.beginPath();
    let prev = null;
    for (const p of this.points) {
      if (p.midi == null || p.t < from - 1) {
        prev = null;
        continue;
      }
      const px = x(p.t), py = y(p.midi);
      if (prev != null && Math.abs(p.midi - prev) < JUMP) g.lineTo(px, py);
      else g.moveTo(px, py);
      prev = p.midi;
    }
    g.stroke();
    g.shadowBlur = 0;

    // The singer's line, white, drawn as the track sings it.
    const stroke = (from, until) => {
      g.beginPath();
      let prev = null;
      for (const p of this.original) {
        if (p.at < from) continue;
        if (p.at > until) break;
        const px = x(p.t), py = y(p.midi);
        if (prev != null && !p.cut && Math.abs(p.midi - prev) < JUMP) g.lineTo(px, py);
        else g.moveTo(px, py);
        prev = p.midi;
      }
      g.stroke();
    };
    if (this.original) {
      g.lineWidth = Math.max(2, row * 0.22);
      g.strokeStyle = g.shadowColor = c.singer;
      g.shadowBlur = row * 0.6 * c.glow;
      stroke(-Infinity, song ?? Infinity);
      // The Line check: each judged note's stretch turns green or red once the track has sung it, with a pop.
      for (const n of this.notes ?? []) {
        const since = song == null ? Infinity : song - n.end;
        if (since < 0) continue;
        g.globalAlpha = Math.min(1, since / MARK_IN);
        g.lineWidth = Math.max(2, row * 0.22) * (1 + 0.9 * Math.exp(-since / POP));
        g.strokeStyle = g.shadowColor = n.hit ? c.hit : c.miss;
        stroke(n.start, n.end);
      }
      g.globalAlpha = 1;
      g.shadowBlur = 0;
    }
    const head = this.points.at(-1);
    if (!this.key && head?.midi != null) {
      g.fillStyle = c.head;
      g.beginPath();
      g.arc(x(head.t), y(head.midi), row * 0.26, 0, Math.PI * 2);
      g.fill();
    }
  }
}

const WHITE = [0, 2, 4, 5, 7, 9, 11];
const BLACK = [[1, 1], [3, 2], [6, 4], [8, 5], [10, 6]]; // [pitch class, white keys to its left]

export class Piano {
  constructor(root) {
    this.keys = [];
    this.now = -1;
    const make = (pc, kind, at) => {
      const el = document.createElement('div');
      el.className = `key ${kind}`;
      el.dataset.pc = pc;
      el.style.setProperty('--at', at);
      el.append(Object.assign(document.createElement('span'), { textContent: PITCH_NAMES[pc] }), Object.assign(document.createElement('i'), { className: 'dot' }));
      root.append(el);
      this.keys[pc] = el;
    };
    WHITE.forEach((pc, i) => make(pc, 'white', i));
    BLACK.forEach(([pc, at]) => make(pc, 'black', at));
  }

  /** Lights each key by its share of the singing; `now` = the note being sung (-1 for none). */
  show(hist, now) {
    const max = Math.max(...hist);
    this.keys.forEach((el, pc) => el.style.setProperty('--w', max > 0 ? (hist[pc] / max).toFixed(2) : '0'));
    if (now !== this.now) {
      this.keys[this.now]?.classList.remove('now');
      this.keys[now]?.classList.add('now');
      this.now = now;
    }
  }

  /** The locked key: its scale lit (the singing's own fill goes), its tonic marked, the keys named as the key writes them. */
  showKey(key) {
    const names = spelling(key);
    this.keys.forEach((el, pc) => {
      el.style.setProperty('--w', '0');
      el.classList.toggle('in', key.scale.includes(pc));
      el.classList.toggle('tonic', pc === key.tonic);
      el.classList.remove('now');
      el.firstChild.textContent = names[pc];
    });
    this.now = -1;
  }

  clear() {
    this.keys.forEach((el, pc) => {
      el.style.setProperty('--w', '0');
      el.classList.remove('now', 'in', 'tonic');
      el.firstChild.textContent = PITCH_NAMES[pc];
    });
    this.now = -1;
  }
}
