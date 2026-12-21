// Security-paper line work, generated: hypotrochoid rosettes and interlaced wave bands,
// the way banknote engravers build guilloche. Pure geometry, returned as SVG path data.

const f = (n: number) => n.toFixed(2);

/** A hypotrochoid rosette centred on (cx, cy). */
export function rosette(cx: number, cy: number, R: number, r: number, d: number, scale: number, steps = 1400): string {
  // The curve closes after r / gcd(R, r) turns of the rolling circle.
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  const turns = r / gcd(R, r);
  const total = Math.PI * 2 * turns;
  let path = "";
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * total;
    const x = (R - r) * Math.cos(t) + d * Math.cos(((R - r) / r) * t);
    const y = (R - r) * Math.sin(t) - d * Math.sin(((R - r) / r) * t);
    path += `${i ? "L" : "M"}${f(cx + x * scale)} ${f(cy + y * scale)}`;
  }
  return path + "Z";
}

/** A band of `count` sine lines across a width, each phase-shifted so they braid. */
export function waveBand(width: number, y: number, amp: number, period: number, count: number, spread: number): string[] {
  const lines: string[] = [];
  for (let k = 0; k < count; k++) {
    const phase = (k / count) * Math.PI * 2;
    const yk = y + (k - (count - 1) / 2) * spread;
    let p = "";
    for (let x = 0; x <= width; x += 4) {
      const yy = yk + amp * Math.sin((x / period) * Math.PI * 2 + phase) * Math.cos((x / (period * 7.3)) * Math.PI * 2);
      p += `${x ? "L" : "M"}${f(x)} ${f(yy)}`;
    }
    lines.push(p);
  }
  return lines;
}
