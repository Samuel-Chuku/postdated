// Money on screen: USDC has 7 decimals on chain and two on screen, rounded half up.
// Presentation only; amounts themselves come from @postdated/sdk.

const UNITS_PER_CENT = 100_000n;

/** Whole units and cents, rounded half up (away from zero) from the contract's 7-decimal value. */
export function toCents(units: bigint): { negative: boolean; whole: bigint; cents: bigint } {
  const negative = units < 0n;
  const abs = negative ? -units : units;
  const total = (abs + UNITS_PER_CENT / 2n) / UNITS_PER_CENT;
  return { negative: negative && total > 0n, whole: total / 100n, cents: total % 100n };
}

/** 1234567 -> "1,234,567" */
export function groupThousands(n: bigint, group = ","): string {
  return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, group);
}

/** "1,988.56", or "−11.44" with the true minus sign. */
export function formatUsdc(units: bigint, group = ",", decimal = "."): string {
  const { negative, whole, cents } = toCents(units);
  return `${negative ? "\u2212" : ""}${groupThousands(whole, group)}${decimal}${cents.toString().padStart(2, "0")}`;
}

/** The full 7-decimal value, for a Ledger row's title. */
export function formatExact(units: bigint, group = ",", decimal = "."): string {
  const negative = units < 0n;
  const abs = negative ? -units : units;
  return `${negative ? "\u2212" : ""}${groupThousands(abs / 10_000_000n, group)}${decimal}${(abs % 10_000_000n).toString().padStart(7, "0")}`;
}
