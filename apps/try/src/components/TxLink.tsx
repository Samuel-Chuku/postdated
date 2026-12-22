import { Id } from "../ui/Id.tsx";

/** A step's transaction, as an Id. A step whose tx is already on chain from an earlier visit shows none. */
export function TxLink({ hash }: { hash: string; label?: string }) {
  if (!hash) return null;
  return <Id value={hash} kind="tx" />;
}
