// Draws the stage again as its pictures arrive: a draw is the whole picture,
// so a hundred arrivals must not be a hundred draws, and a draw that takes long
// must leave the page time to answer before the next one.

export interface DrawPacer {
  /** Something new is to be drawn: soon, with whatever else arrives meanwhile. */
  request(): void;
  cancel(): void;
}

export interface DrawPacerOptions {
  /** Defaults to the real global; injectable for testing. */
  requestAnimationFrame?: (callback: FrameRequestCallback) => number;
  /** The clock, in milliseconds. Defaults to `performance.now`; injectable for testing. */
  now?: () => number;
}

const LEAST_PAUSE_MS = 60;
/** The pause after a draw, as so many times what it took. */
const PAUSE_PER_COST = 3;

export function createDrawPacer(
  draw: () => void,
  options: DrawPacerOptions = {},
): DrawPacer {
  const now = options.now ?? (() => performance.now());
  const requestFrame =
    options.requestAnimationFrame ??
    globalThis.requestAnimationFrame.bind(globalThis);
  let waiting = false;
  let cancelled = false;
  let notBefore = Number.NEGATIVE_INFINITY;

  function drawAtNextFrame(): void {
    requestFrame(() => {
      waiting = false;
      if (cancelled) return;
      const start = now();
      draw();
      const end = now();
      notBefore =
        end + Math.max(LEAST_PAUSE_MS, PAUSE_PER_COST * (end - start));
    });
  }

  return {
    request() {
      if (waiting || cancelled) return;
      waiting = true;
      const pause = notBefore - now();
      if (pause > 0) {
        setTimeout(drawAtNextFrame, pause);
      } else {
        drawAtNextFrame();
      }
    },
    cancel() {
      cancelled = true;
    },
  };
}
