// Display helpers. Presentation only; amounts and rules come from @postdated/sdk.

/** GB7X…Q2LM */
export const short = (s: string, n = 4) => (s.length > n * 2 + 1 ? `${s.slice(0, n)}…${s.slice(-n)}` : s);
