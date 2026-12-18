// The Volumes' faders (yam, 2026-12-17, on the iPhone: "the volume bars are broken on the phone, too small."): drawn by
// the page, never by the browser (an iPhone drew its own there, its knobs bigger than the box and its tracks through
// the names), and moved by a press anywhere on one, to where it's pressed (an iPhone's own moves only from its knob).

/**
 * The level a press puts a fader at: along its track (the drawn bar), from the bottom up on an upright one (the chart's
 * edge), from the left on a lying one (beside YouTube's box on a phone); held to the ends, to the hundredth.
 * @param {{ left: number, bottom: number, width: number, height: number }} track the track's box on the page
 * @param {number} x the press, across the page
 * @param {number} y the press, down the page
 * @returns {number | null} 0-1; null for a track with no size (not laid out)
 */
export function faderAt(track, x, y) {
  if (!(track.width > 0 && track.height > 0)) return null;
  const along = track.height > track.width ? (track.bottom - y) / track.height : (x - track.left) / track.width;
  return Math.round(Math.min(1, Math.max(0, along)) * 100) / 100;
}
