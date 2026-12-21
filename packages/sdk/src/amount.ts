// USDC amounts are i128 with 7 decimals on chain; here they are bigint units.

export const DECIMALS = 7;
const SCALE = 10n ** BigInt(DECIMALS);

/** Parse "2000", "2,000.50" or a number into units. Rejects more than 7 decimals and negatives. */
export function usdc(value: string | number): bigint {
  const text = (typeof value === "number" ? value.toFixed(DECIMALS) : value).replace(/[,_\s]/g, "");
  const m = /^(\d+)(?:\.(\d{0,7}))?$/.exec(text);
  if (!m) throw new Error(`not a USDC amount: ${value}`);
  return BigInt(m[1]) * SCALE + BigInt((m[2] ?? "").padEnd(DECIMALS, "0"));
}

/** Format units as "2,000.00" (at least `min` decimals, trailing zeros trimmed past that). */
export function formatUsdc(units: bigint, min = 2): string {
  const neg = units < 0n;
  const abs = neg ? -units : units;
  const whole = (abs / SCALE).toLocaleString("en-US");
  let frac = (abs % SCALE).toString().padStart(DECIMALS, "0").replace(/0+$/, "");
  if (frac.length < min) frac = frac.padEnd(min, "0");
  return `${neg ? "-" : ""}${whole}${frac ? `.${frac}` : ""}`;
}

const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

function under1000(n: number): string {
  const parts: string[] = [];
  if (n >= 100) {
    parts.push(`${ONES[Math.floor(n / 100)]} hundred`);
    n %= 100;
  }
  if (n >= 20) parts.push(TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : ""));
  else if (n > 0 || parts.length === 0) parts.push(ONES[n]);
  return parts.join(" ");
}

/** The amount line of a cheque: "Two thousand and 50/100". Whole part up to 999,999,999. */
export function amountInWords(units: bigint): string {
  const whole = Number(units / SCALE);
  const cents = Number((units % SCALE) / 10n ** BigInt(DECIMALS - 2));
  const groups: [number, string][] = [[1_000_000, "million"], [1_000, "thousand"]];
  let n = whole;
  const out: string[] = [];
  for (const [size, name] of groups) {
    if (n >= size) {
      out.push(`${under1000(Math.floor(n / size))} ${name}`);
      n %= size;
    }
  }
  if (n > 0 || out.length === 0) out.push(under1000(n));
  const words = out.join(" ");
  return `${words[0].toUpperCase()}${words.slice(1)} and ${String(cents).padStart(2, "0")}/100`;
}
