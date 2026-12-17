// Confetti for a win (yam, 2026-12-16: "lets also add more game juice / satisfactory so loss/wins feel bigger"): paper
// bits flung up and out from a point, slowed by the air and pulled down, fluttering as they turn, fading at the end of
// their life. Drawn on one canvas over the stage, only while there are any. Places are shares of the stage (0..1 across
// and down), so it looks the same at any size; the flinging and the falling are pure, so Node tests them.

export const CONFETTI = {
  gravity: 1.5, // stage heights per s², down
  drag: 1.4, // of its speed lost per s, to the air
  speed: [0.9, 1.9], // stage heights per s at the fling
  spread: 1.15, // radians either side of straight up
  life: [1.5, 2.6], // s
  size: [0.014, 0.026], // of the stage's width
  fade: 0.35, // s of its life it fades out over
};

const between = ([lo, hi], r) => lo + (hi - lo) * r;

/**
 * Confetti flung from a point: `count` bits up and out, `spread` radians either side of `angle` (straight up: -π/2),
 * the stronger `power` the faster.
 * @returns {{ x: number, y: number, vx: number, vy: number, size: number, color: string, turn: number, spin: number, flip: number, flutter: number, age: number, life: number }[]}
 */
export function fling(count, { x, y, colors, angle = -Math.PI / 2, spread = CONFETTI.spread, power = 1 }, random = Math.random) {
  return Array.from({ length: count }, (_, i) => {
    const a = angle + (random() * 2 - 1) * spread, speed = between(CONFETTI.speed, random()) * power;
    return {
      x, y, vx: Math.cos(a) * speed * 0.56, vy: Math.sin(a) * speed, // across is in widths: a 9:16 stage's width is 0.56 of its height
      size: between(CONFETTI.size, random()), color: colors[i % colors.length],
      turn: random() * Math.PI * 2, spin: (random() * 2 - 1) * 9, flip: random() * Math.PI * 2, flutter: 6 + random() * 8,
      age: 0, life: between(CONFETTI.life, random()),
    };
  });
}

/** The bits dt s on: slowed by the air, pulled down, turning; the ones past their life gone. */
export function step(bits, dt) {
  const keep = Math.exp(-CONFETTI.drag * dt);
  const out = [];
  for (const b of bits) {
    b.age += dt;
    if (b.age >= b.life) continue;
    b.vx *= keep;
    b.vy = b.vy * keep + CONFETTI.gravity * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.turn += b.spin * dt;
    b.flip += b.flutter * dt;
    out.push(b);
  }
  return out;
}

export class Burst {
  /** @param {HTMLCanvasElement} canvas over the stage, its size */
  constructor(canvas) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.bits = [];
    this.last = 0;
    this.raf = 0;
  }

  /** More confetti (`fling`'s options); none where motion is turned down. */
  fire(count, options) {
    if (!count || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    this.bits.push(...fling(count, options));
    if (!this.raf) {
      this.last = performance.now();
      this.raf = requestAnimationFrame(t => this.frame(t));
    }
  }

  /** All of it gone at once. */
  clear() {
    this.bits = [];
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.g.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  frame(now) {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.bits = step(this.bits, dt);
    const { canvas, g } = this;
    const dpr = globalThis.devicePixelRatio || 1;
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    g.clearRect(0, 0, w, h);
    for (const b of this.bits) {
      const size = b.size * w;
      g.save();
      g.globalAlpha = Math.min(1, (b.life - b.age) / CONFETTI.fade);
      g.translate(b.x * w, b.y * h);
      g.rotate(b.turn);
      g.scale(1, Math.cos(b.flip)); // turning over: it narrows and widens
      g.fillStyle = b.color;
      g.fillRect(-size / 2, -size * 0.3, size, size * 0.6);
      g.restore();
    }
    this.raf = this.bits.length ? requestAnimationFrame(t => this.frame(t)) : 0;
  }
}
