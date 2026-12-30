// Zooming the view on a monitor, with + and - (or =) or the mouse wheel. Each camera
// has its own, kept with the other choices (zoom in simPrefs). A headset can't zoom.
// The game's scripts/view_zoom.gd is the same: keep them so.

const STEP = 1.1;
/** Steps: as far out as it goes (0.62 times), and in (4.6 times). */
export const ZOOM_OUT = -5;
export const ZOOM_IN = 16;
/** Degrees, up and down. */
const WIDEST = 105;

export const zoomLimit = (step: number) => Math.min(ZOOM_IN, Math.max(ZOOM_OUT, Math.round(step))) || 0;

export const zoomTimes = (step: number) => STEP ** step;

/** The field of view (degrees) that shows things `by` times the size. */
export const zoomFov = (degrees: number, by: number) =>
  Math.min(Math.max(degrees, WIDEST), (2 * Math.atan(Math.tan((degrees * Math.PI) / 360) / by) * 180) / Math.PI);

/**
 * Seen from above: the middle of the picture along one side of the track, where `half`
 * is how much of it shows either side. It follows the car, but not out past the track's
 * edges; with the whole side in view it's the track's own middle.
 */
export function zoomMiddle(car: number, length: number, half: number) {
  const margin = 0.75;
  return half * 2 >= length + margin * 2 ? length / 2 : Math.min(length + margin - half, Math.max(half - margin, car));
}

/** Which way a key zooms (0: it doesn't). */
export const zoomKey = (key: string) => (key === "+" || key === "=" ? 1 : key === "-" || key === "_" ? -1 : 0);

/** Turns the wheel's movements into steps: one for each notch, or for a little way on a trackpad. */
export function zoomWheel() {
  let moved = 0;
  return (event: Pick<WheelEvent, "deltaY" | "deltaMode">) => {
    const by = event.deltaY * (event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? 800 : 1);
    moved = Math.sign(by) === Math.sign(moved) ? moved + by : by;
    if (Math.abs(moved) < 50) return 0;
    const dir = moved > 0 ? -1 : 1;
    moved = 0;
    return dir;
  };
}
