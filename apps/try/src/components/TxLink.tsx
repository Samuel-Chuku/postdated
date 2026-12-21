import { txUrl } from "@postdated/sdk";
import { net } from "../lib/net.ts";

export function TxLink({ hash, label }: { hash: string; label?: string }) {
  if (!hash) return <span className="tx tx--known">already on chain</span>;
  return (
    <a className="tx" href={txUrl(net, hash)} target="_blank" rel="noreferrer" title={`Open transaction ${hash} on stellar.expert`}>
      {label ?? `tx ${hash.slice(0, 6)}`}
      <svg viewBox="0 0 12 12" aria-hidden="true">
        <path d="M4 2h6v6M10 2 3 9" />
      </svg>
    </a>
  );
}
