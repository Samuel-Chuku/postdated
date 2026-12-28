// One place the pool's cash can be, drawn as a tank filled to its share of that cash. On ice, frost grows over it
// and the surface stops moving.
import type { ReactNode } from "react";
import { Snowflake } from "lucide-react";
import { useUiText } from "../ui/text.tsx";
import { formatUsdc } from "../ui/money.ts";

export function Tank({ icon, label, units, level, tone, iced, status }: {
  icon: ReactNode;
  label: string;
  /** undefined while unknown. */
  units?: bigint;
  /** 0 to 1. */
  level: number;
  tone: "cash" | "lent";
  iced?: boolean;
  status?: string;
}) {
  const ui = useUiText();
  // Any money at all shows as a sliver; none shows as empty.
  const height = level <= 0 ? 0 : Math.max(8, Math.min(1, level) * 88);
  return (
    <div className={`pd-tank is-${tone}${iced ? " is-iced" : ""}${height === 0 ? " is-empty" : ""}`}>
      <p className="pd-tank__label">
        {icon}
        <span>{label}</span>
        {status && (
          <span className="pd-tank__status" aria-live="polite">
            {iced && <Snowflake size={14} strokeWidth={2} aria-hidden="true" />}
            {status}
          </span>
        )}
      </p>
      <p className="pd-tank__sum">{units === undefined ? "…" : <>{formatUsdc(units, ui.group, ui.decimal)} <small>USDC</small></>}</p>
      <div className="pd-tank__glass" aria-hidden="true">
        <div className="pd-tank__fill" style={{ height: `${height}%` }}>
          <svg className="pd-tank__wave" viewBox="0 0 240 12" preserveAspectRatio="none">
            <path d="M0 6Q15 0 30 6T60 6T90 6T120 6T150 6T180 6T210 6T240 6V12H0Z" />
          </svg>
        </div>
        <div className="pd-tank__frost">
          <Snowflake size={28} strokeWidth={1.5} />
          <Snowflake size={18} strokeWidth={1.5} />
          <Snowflake size={22} strokeWidth={1.5} />
        </div>
      </div>
    </div>
  );
}
