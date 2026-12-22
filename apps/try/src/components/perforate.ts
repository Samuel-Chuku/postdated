// Banks punch "PAID" through a cleared cheque as a row of holes. This draws any word that way,
// from a 5×7 dot font with the letters the page's languages need.
const GLYPHS: Record<string, string[]> = {
  A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  B: ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
  D: ["####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."],
  E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
  G: [".###.", "#...#", "#....", "#.###", "#...#", "#...#", ".###."],
  H: ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  I: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "#####"],
  L: ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
  O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  P: ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
  Y: ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."],
  Z: ["#####", "....#", "...#.", "..#..", ".#...", "#....", "#####"],
};
/** Accented letters: the base glyph plus one hole above it, in the given column. */
const ACCENTS: Record<string, [string, number]> = { É: ["E", 3] };

export interface Hole {
  x: number;
  y: number;
}

/** Hole centres in grid units (one letter is 5 wide, with one blank column between letters). Row -2 is the accent row. */
export function perforate(word: string): { holes: Hole[]; cols: number } {
  const holes: Hole[] = [];
  let col = 0;
  for (const ch of word.toUpperCase()) {
    const accent = ACCENTS[ch];
    const g = GLYPHS[accent ? accent[0] : ch];
    if (!g) {
      col += 3; // spaces and anything not in the font
      continue;
    }
    g.forEach((row, y) => [...row].forEach((c, x) => c === "#" && holes.push({ x: col + x, y })));
    if (accent) holes.push({ x: col + accent[1], y: -2 });
    col += 6;
  }
  return { holes, cols: Math.max(0, col - 1) };
}
