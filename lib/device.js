// The mic or camera picked in setup, else the browser's own. A picked one can be gone (unplugged, a phone not about, an
// id another address was given), and the browser, asked for exactly it, throws (OverconstrainedError, NotFoundError):
// Start said "OverconstrainedError" with yam's picked mic gone (2026-12-19), where the camera had fallen back all along.

/**
 * `open(id)`, the picked one; failing that for any reason but a refusal (NotAllowedError: the browser's own would be
 * refused too), `open()`.
 */
export async function openPicked(open, id) {
  if (!id) return open();
  try {
    return await open(id);
  } catch (err) {
    if (err?.name === 'NotAllowedError') throw err;
    console.warn(`The picked device can't be opened (${err?.name ?? err}): the browser's own instead`);
    return open();
  }
}
