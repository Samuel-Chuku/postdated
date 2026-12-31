// Cash now pricing, the same integer maths as the pool contract's price_and_fee (spec/postdated.md):
//   price = floor(F × YEAR × 10000 / (YEAR × 10000 + rate_bps × s))
//   fee   = floor((F − price) × fee_bps / 10000)
// With s = days × DAY_SECONDS and YEAR = 365 × DAY_SECONDS, DAY_SECONDS cancels, so this needs only days.
// For a quote on a real cheque, ask the contract (Postdated.quote): it also knows the exact seconds left.

const BPS = 10_000n;

export interface Pricing {
  /** Paid to the holder now. */
  price: bigint;
  /** Paid to the treasury; comes out of the savers' discount, not the holder's payout. */
  fee: bigint;
  /** Face minus price. */
  discount: bigint;
  /** What the savers keep: the discount less the fee. */
  savers: bigint;
}

/** The same price, for a cheque due in `seconds`: it rises to the face value as the date comes. */
export function priceAt(face: bigint, seconds: number, rateBps: number, daySeconds: number): bigint {
  const year = 365n * BigInt(daySeconds) * BPS;
  return (face * year) / (year + BigInt(rateBps) * BigInt(Math.max(0, Math.ceil(seconds))));
}

export function priceFor(face: bigint, days: number, rateBps: number, feeBps: number): Pricing {
  if (face < 0n || days < 0 || !Number.isInteger(days)) throw new RangeError("face and days must be non-negative, days whole");
  const year = 365n;
  const price = (face * year * BPS) / (year * BPS + BigInt(rateBps) * BigInt(days));
  const fee = ((face - price) * BigInt(feeBps)) / BPS;
  return { price, fee, discount: face - price, savers: face - price - fee };
}
