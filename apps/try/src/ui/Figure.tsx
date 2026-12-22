import { formatExact, toCents, groupThousands } from "./money.ts";
import { useUiText } from "./text.tsx";
import "./figure.css";

export type FigureSize = "hero" | "cheque" | "stat" | "strip" | "sm" | "body" | "small";

/**
 * Every USDC amount on screen. Lining figures; proportional when it stands alone, tabular (`tab`) in
 * columns that must align. At display sizes the two cents digits are raised at 0.6em.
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
  const raised = size === "hero" || size === "cheque" || size === "stat" || size === "strip";
  const c = cents.toString().padStart(2, "0");
  return (
    <span className={`pd-figure pd-figure--${size} ${tab ? "pd-tab" : "pd-num"} ${className}`} title={exactTitle ? `${formatExact(units, group, decimal)} USDC` : undefined}>
      {negative ? "\u2212" : ""}
      {groupThousands(whole, group)}{decimal}{raised ? <span className="pd-figure__cents">{c}</span> : c}
      {unit && <span className="pd-figure__unit">USDC</span>}
    </span>
  );
}
