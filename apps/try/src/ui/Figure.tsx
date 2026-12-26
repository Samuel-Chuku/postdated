import { formatExact, toCents, groupThousands } from "./money.ts";
import { useUiText } from "./text.tsx";
import "./figure.css";

/** quote 44 · cheque 34 · stat 30 · strip 22 (accounts row) · list 18 · body 15 · sm 14 · small 13. `hero` is the quote size. */
export type FigureSize = "quote" | "hero" | "cheque" | "stat" | "strip" | "list" | "body" | "sm" | "small";

/**
 * Every USDC amount on screen. Lining figures; proportional when it stands alone, tabular (`tab`) in
 * columns that must align. Two decimals, rounded half up; the unit follows at 45% of the size.
 */
export function Figure({ units, size = "body", tab = false, unit = true, exactTitle = false, className = "" }: {
  units: bigint;
  size?: FigureSize;
  tab?: boolean;
  unit?: boolean;
  /** Put the full 7 decimals in the title (the Ledger only). */
  exactTitle?: boolean;
  className?: string;
}) {
  const { group, decimal } = useUiText();
  const { negative, whole, cents } = toCents(units);
  const c = cents.toString().padStart(2, "0");
  return (
    <span className={`pd-figure pd-figure--${size} ${tab ? "pd-tab" : "pd-num"} ${className}`} title={exactTitle || size === "cheque" || size === "quote" || size === "hero" ? `${formatExact(units, group, decimal)} USDC` : undefined}>
      {negative ? "\u2212" : ""}
      {groupThousands(whole, group)}{decimal}{c}
      {unit && <span className="pd-figure__unit">USDC</span>}
    </span>
  );
}
