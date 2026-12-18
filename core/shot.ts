// Pure: screenshot planning (scroll steps to stitch a region) & difference matting for transparent backgrounds.

export interface Region { x: number; y: number; width: number; height: number } // document CSS px

/** Max output size: browsers cap canvases near 32767 px a side & ~268M pixels. */
export const MAX_SIDE = 16384;

/**
 * Scroll positions that cover `region` with viewports of `viewH`, & the slice each one contributes.
 * `maxScroll` is the page's largest scrollY. Slices are in document px.
 */
export function planSteps(region: Region, viewH: number, maxScroll: number): { scrollY: number; from: number; to: number }[] {
  const steps: { scrollY: number; from: number; to: number }[] = [];
  let y = region.y;
  const end = region.y + region.height;
  while (y < end - 0.5) {
    const scrollY = Math.max(0, Math.min(y, maxScroll));
    const to = Math.min(end, scrollY + viewH);
    if (to <= y) break; // can't scroll further: rest is unreachable
    steps.push({ scrollY, from: y, to });
    y = to;
  }
  return steps;
}

/**
 * Difference matting: the same pixels captured over a white & a black background give the true colour & alpha.
 * alpha = 1 - (white - black) / 255; colour = black / alpha. Arrays are RGBA bytes of equal length; returns RGBA.
 */
export function matte(onWhite: Uint8ClampedArray, onBlack: Uint8ClampedArray): Uint8ClampedArray {
  const out = new Uint8ClampedArray(onWhite.length);
  for (let i = 0; i < onWhite.length; i += 4) {
    // Alpha from the channel with the largest difference is the most robust to compression noise.
    const d = Math.max(onWhite[i]! - onBlack[i]!, onWhite[i + 1]! - onBlack[i + 1]!, onWhite[i + 2]! - onBlack[i + 2]!);
    // Pixels outside the captured image (crop past its edge) are empty in both captures: keep them transparent,
    // or they would read as opaque black (no difference between the white & black captures).
    const cover = Math.min(onWhite[i + 3]!, onBlack[i + 3]!) / 255;
    const a = Math.min(1, Math.max(0, 1 - d / 255));
    out[i + 3] = Math.round(a * cover * 255);
    if (a * cover < 1 / 255) continue;
    out[i] = onBlack[i]! / a;
    out[i + 1] = onBlack[i + 1]! / a;
    out[i + 2] = onBlack[i + 2]! / a;
  }
  return out;
}

/** Output scales available on this screen: captures are at the device pixel ratio, so larger scales would only be upsampled. */
export function scalesFor(dpr: number): number[] {
  return [1, 2, 3].filter((s) => s <= Math.max(1, Math.round(dpr * 100) / 100));
}
