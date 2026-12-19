// LRCLIB (lrclib.net: free timed lyrics, no key): every ask the game makes of it, the page's (a stored song's words, by
// their id) and the Mac's (a new song's, looked up). It limits how often one connection asks: a 429 (too many) says
// how long to wait (Retry-After), and that's waited out and asked again, no other ask going out meanwhile (yam,
// 2026-12-19: "on phone i get lrclib answered 429").

export const LRCLIB = 'https://lrclib.net/api';

/**
 * A 429's wait: what LRCLIB says (Retry-After), else `first` s a try; `tries` asks in all. A wait past `most` s isn't
 * waited out: the 429 is the answer, and the asks until then get one too without going out.
 */
export const TOO_MANY = { tries: 3, first: 2, most: 20 };

/** When LRCLIB said to ask again (ms, `Date.now`'s clock): shared by every ask that's given no `held` of its own. */
const HELD = { until: 0 };

/** Retry-After's seconds (a count of them, or a date), or null when it says neither. */
export function retryAfter(value, now = Date.now()) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  if (/^\d+(\.\d+)?$/.test(text)) return Number(text);
  const at = Date.parse(text);
  return Number.isFinite(at) ? Math.max(0, (at - now) / 1000) : null;
}

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * LRCLIB asked, `fetch(url, init)`: its answer. A 429 comes back only when it's said too many `TOO_MANY.tries` times,
 * or to wait past `TOO_MANY.most`. held: when to ask again, shared by the asks (tests give their own).
 * @returns {Promise<Response>}
 */
export async function askLrclib(url, init = {}, { fetch = globalThis.fetch, sleep = pause, now = Date.now, held = HELD } = {}) {
  for (let tries = 1; ; tries++) {
    const left = held.until - now();
    if (left > TOO_MANY.most * 1000) return new Response(null, { status: 429 }); // held past a wait worth waiting
    if (left > 0) await sleep(left);
    const res = await fetch(url, init);
    if (res.status !== 429) return res;
    const wait = retryAfter(res.headers?.get?.('retry-after'), now()) ?? TOO_MANY.first * tries;
    held.until = Math.max(held.until, now() + wait * 1000);
    if (tries >= TOO_MANY.tries || wait > TOO_MANY.most) return res;
  }
}
