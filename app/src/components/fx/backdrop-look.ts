// How a screen's backdrop photo and the veil over it are mixed in each scheme (fx/surface Backdrop). Pure, so the node
// tests load it.

/** Photo opacity and the veil's four stops, top to bottom. `veil` is the scheme's veil color as `r,g,b`. */
export function backdropLook(scene: { veil?: number; veilTop?: number }, strength: number, dark: boolean, veil: string): { opacity: number; colors: [string, string, string, string] } {
  const c = (a: number) => `rgba(${veil},${a})`;
  if (dark) {
    const v = scene.veil ?? 0.18;
    return { opacity: strength, colors: [c(scene.veilTop ?? 0.7), c(v), c(Math.min(v + 0.12, 0.9)), c(0.86)] };
  }
  // The daylight photos are all in one bright band (scripts/gunduz-sahne.py), so no scene needs a veil of its own, and a
  // quiet screen (a low `strength`) keeps most of its picture.
  return { opacity: 0.4 + 0.6 * strength, colors: [c(0.62), c(0.04), c(0.1), c(0.4)] };
}
