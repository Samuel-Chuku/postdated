import { useState } from "react";
import { useUiText } from "../ui/text.tsx";

/** A link on its own line with Copy beside it. */
export function CopyLink({ href, onCopy }: { href: string; onCopy?: () => void }) {
  const ui = useUiText();
  const [copied, setCopied] = useState(false);
  const copy = () => {
    onCopy?.();
    navigator.clipboard
      .writeText(href)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      })
      .catch(() => undefined);
  };
  return (
    <span className="pd-write__url">
      <a href={href}>{href}</a>
      <button type="button" className="pd-write__copy" onClick={copy}>
        {copied ? ui.id.copied : ui.id.copy}
      </button>
    </span>
  );
}
