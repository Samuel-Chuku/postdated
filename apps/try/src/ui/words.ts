// The cheque's amount in words: "Two thousand and 00/100 USDC". Never hand-typed on a cheque.
import { toCents } from "./money.ts";

const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const SCALES = ["", "thousand", "million", "billion", "trillion", "quadrillion", "quintillion", "sextillion", "septillion", "octillion", "nonillion", "decillion", "undecillion", "duodecillion"];

function below1000(n: number): string {
  const parts: string[] = [];
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  if (hundreds) parts.push(`${ONES[hundreds]} hundred`);
  if (rest >= 20) parts.push(rest % 10 ? `${TENS[Math.floor(rest / 10)]}-${ONES[rest % 10]}` : TENS[Math.floor(rest / 10)]!);
  else if (rest) parts.push(ONES[rest]!);
  return parts.join(" ");
}

/** A whole number in English words, lower case. */
export function wholeInWords(n: bigint): string {
  if (n === 0n) return "zero";
  const groups: string[] = [];
  for (let scale = 0; n > 0n; scale++, n /= 1000n) {
    const g = Number(n % 1000n);
    if (g) groups.unshift(SCALES[scale] ? `${below1000(g)} ${SCALES[scale]}` : below1000(g));
  }
  return groups.join(" ");
}

/** An i128 USDC amount (7 decimals) as a cheque writes it: "One thousand nine hundred eighty-eight and 56/100 USDC". */
export function amountInWords(units: bigint): string {
  const { negative, whole, cents } = toCents(units);
  const words = wholeInWords(whole);
  const text = `${words.charAt(0).toUpperCase()}${words.slice(1)} and ${cents.toString().padStart(2, "0")}/100 USDC`;
  return negative ? `Minus ${text.charAt(0).toLowerCase()}${text.slice(1)}` : text;
}
