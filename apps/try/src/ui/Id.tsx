import { useState } from "react";
import { net } from "../lib/net.ts";
import { useUiText } from "./text.tsx";
import "./id.css";

export type IdKind = "account" | "contract" | "tx";

/** First 4 and last 4: CDLZ…F3KQ, 7a3f…91c2. */
export const shortId = (s: string) => (s.length > 9 ? `${s.slice(0, 4)}…${s.slice(-4)}` : s);

export function explorerUrl(kind: IdKind, value: string): string {
  return `${net.explorer}/${kind}/${value}`;
}

/**
 * An address, contract id or transaction hash: mono, shortened, linked to the explorer with ↗.
 * `copy` adds a quiet Copy button that shows on hover and keyboard focus.
 */
export function Id({ value, kind, copy = true, className = "" }: { value: string; kind: IdKind; copy?: boolean; className?: string }) {
  const [copied, setCopied] = useState(false);
  const text = useUiText().id;
  const doCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard refused: the full value is still in the title */
    }
  };
  return (
    <span className={`pd-id ${className}`}>
      <a className="pd-id__link" href={explorerUrl(kind, value)} target="_blank" rel="noreferrer" title={value} aria-label={text.opens(kind, value)}>
        {shortId(value)}
        <span className="pd-id__out pd-out" aria-hidden="true">{"↗\uFE0E"}</span>
      </a>
      {copy && (
        <button type="button" className="pd-id__copy" onClick={doCopy} aria-label={copied ? text.copied : `${text.copy} ${value}`}>
          {copied ? text.copied : text.copy}
        </button>
      )}
    </span>
  );
}
