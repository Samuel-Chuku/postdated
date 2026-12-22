// apps/try/src/ui/guilloche.ts — the only guilloché in the product
export function guillochePath(w = 480, h = 96, lines = 9): string {
  let d = "";
  for (let k = 0; k < lines; k++) {
    const base = h * (0.5 + (k - (lines - 1) / 2) * 0.07);
    for (let x = 0; x <= w; x += 4) {
      const y = base
        + 10 * Math.sin((x / w) * Math.PI * 6 + k * 0.7)
        + 6 * Math.sin((x / w) * Math.PI * 14 - k * 1.3);
      d += `${x === 0 ? "M" : "L"}${x},${y.toFixed(1)}`;
    }
  }
  return d;
}

/** Computed once: the path never changes, only its stroke colour does. */
export const GUILLOCHE = guillochePath();
