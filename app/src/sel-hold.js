// While text is selected in the terminal, the screen holds still (DESIGN.md「选字时画面不动」):
// output that arrives then waits here, already credited to the Mac, and is drawn when the
// selection ends. An agent that redraws in place (Antigravity: ~12 frames a second on the
// alternate screen) would otherwise change the text under the selection before Copy.

/** Held bytes past this end the selection: everything is drawn, nothing is lost. */
export const HOLD_MAX = 1024 * 1024;

export function createHold(max = HOLD_MAX) {
  let parts = [];
  let size = 0;
  return {
    /** Keeps the bytes; false once more than `max` is held (the caller ends the selection). */
    keep(bytes) {
      parts.push(bytes);
      size += bytes.length;
      return size <= max;
    },
    /** Everything held, in order; the hold is empty after. */
    take() {
      const all = parts;
      parts = [];
      size = 0;
      return all;
    },
    get size() { return size; },
  };
}

/**
 * Where the system menu points, to the whole point: the page asks Swift again only when this
 * changes (a handle dragged, a scroll, a link found), never because a frame was drawn.
 */
export const menuKey = (rect, url) =>
  [rect.x, rect.y, rect.w, rect.h].map((v) => Math.round(v)).join(',') + (url ? ',url' : '');
