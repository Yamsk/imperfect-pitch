// The game's one address is localhost (2026-12-17, the song in YouTube's own player in the game: yam, after the Embed
// test page, "there was no ui. no piano roll and chart, no lyrics. wdym? it looks completly different and bad."):
// YouTube's player refuses songs to a page at an IP address (2026-12-16: "This video is unavailable", error 150, on
// every song tried at 127.0.0.1; the same songs play at localhost). A browser keeps a page's settings and Seen songs per
// address, so the page at the old one moves itself and hands them over once, in the new address's #hash (a hash stays
// in the browser: it's never sent anywhere). Its storage is passed in, so Node tests it.

export const HOME = 'localhost';
export const CARRY = '#carry=';
const PREFIX = 'keygame.'; // the game's own keys (app.js `store`)

/** Whether a host is an IP address (YouTube refuses songs to a page there). */
export const isAddress = host => /^\d{1,3}(\.\d{1,3}){3}$|^\[/.test(String(host));

/** The game's stored keys, as the #hash that carries them to the new address. */
export function carryOut(storage) {
  const kept = {};
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key?.startsWith(PREFIX)) kept[key] = storage.getItem(key);
  }
  return `${CARRY}${encodeURIComponent(JSON.stringify(kept))}`;
}

/**
 * The old address's keys from the #hash, into this address's storage: only the ones it has none of (what was set here
 * since stays). Returns how many it took (0: no hand-over, or a broken one).
 */
export function carryIn(hash, storage) {
  if (!String(hash).startsWith(CARRY)) return 0;
  let kept;
  try {
    kept = JSON.parse(decodeURIComponent(hash.slice(CARRY.length)));
  } catch {
    return 0;
  }
  let took = 0;
  for (const [key, value] of Object.entries(kept ?? {})) {
    if (!key.startsWith(PREFIX) || typeof value !== 'string' || storage.getItem(key) != null) continue;
    storage.setItem(key, value);
    took++;
  }
  return took;
}
