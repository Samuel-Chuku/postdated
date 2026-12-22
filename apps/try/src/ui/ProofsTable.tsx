import { useState } from "react";
import { Id } from "./Id.tsx";
import { useUiText } from "./text.tsx";
import "./proofs.css";

export interface Claim {
  id: string;
  claim: string;
  command?: string;
  evidence: { test?: string; tx?: string };
}

/** Every claim with the command that checks it. Generated data only: never a hand-written claim. */
export function ProofsTable({ claims, labels }: {
  claims: Claim[];
  labels: { claim: string; network: string; evidence: string; command: string; pending: string; testnet: string; tests: string };
}) {
  return (
    <table className="pd-proofs">
      <thead>
        <tr>
          <th scope="col">{labels.claim}</th>
          <th scope="col">{labels.network}</th>
          <th scope="col">{labels.evidence}</th>
          <th scope="col">{labels.command}</th>
        </tr>
      </thead>
      <tbody>
        {claims.map((c) => (
          <tr key={c.id}>
            <td className="pd-proofs__claim">{c.claim}</td>
            <td className="pd-proofs__net">{c.evidence.tx ? labels.testnet : c.evidence.test ? labels.tests : "—"}</td>
            <td className="pd-proofs__ev">
              {c.evidence.tx ? <Id value={c.evidence.tx} kind="tx" copy={false} /> : c.evidence.test ? <code>{c.evidence.test}</code> : <span className="pd-proofs__pending">{labels.pending}</span>}
            </td>
            <td className="pd-proofs__cmd">{c.command && <Command text={c.command} />}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Command({ text }: { text: string }) {
  const { id } = useUiText();
  const [copied, setCopied] = useState(false);
  return (
    <span className="pd-proofs__command">
      <code>{text}</code>
      <button
        type="button"
        className="pd-btn pd-btn--quiet"
        onClick={() =>
          navigator.clipboard
            .writeText(text)
            .then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1600);
            })
            .catch(() => undefined)
        }
      >
        {copied ? id.copied : id.copy}
      </button>
    </span>
  );
}
