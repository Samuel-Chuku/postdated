import { Fragment, useState } from "react";

/** Long identifiers break after their underscores and spaces, never mid-word. */
function Breakable({ text }: { text: string }) {
  const parts = text.split(/(?<=[_ /])/);
  return (
    <>
      {parts.map((p, i) => (
        <Fragment key={i}>
          {p}
          {i < parts.length - 1 && <wbr />}
        </Fragment>
      ))}
    </>
  );
}
import { Id } from "./Id.tsx";
import { useUiText } from "./text.tsx";
import "./proofs.css";

export interface Claim {
  id: string;
  claim: string;
  command?: string;
  evidence: { test?: string; tx?: string; file?: string };
}

/** Every claim with the command that checks it. Generated data only: never a hand-written claim. */
export function ProofsTable({ claims, labels, fileHref }: {
  claims: Claim[];
  labels: { claim: string; network: string; evidence: string; command: string; pending: string; testnet: string; tests: string; file: string };
  /** Where a repository file links to. */
  fileHref: (path: string) => string;
}) {
  return (
    <div className="pd-proofs">
      <table className="pd-proofs__table">
        <thead>
          <tr>
            <th scope="col">{labels.claim}</th>
            <th scope="col">{labels.network}</th>
            <th scope="col">{labels.evidence}</th>
            <th scope="col">{labels.command}</th>
          </tr>
        </thead>
        <tbody>
          {claims.map((c) => {
            const e = c.evidence;
            const pending = !e.tx && !e.test && !e.file;
            return (
              <tr key={c.id} className={pending ? "is-pending" : undefined}>
                <td className="pd-proofs__claim" data-label={labels.claim}>
                  {c.claim}
                </td>
                <td className="pd-proofs__net" data-label={labels.network}>
                  {e.tx ? labels.testnet : e.test ? labels.tests : e.file ? labels.file : "—"}
                </td>
                <td className="pd-proofs__ev" data-label={labels.evidence}>
                  {e.tx ? (
                    <Id value={e.tx} kind="tx" copy={false} />
                  ) : e.test ? (
                    <code><Breakable text={e.test} /></code>
                  ) : e.file ? (
                    <a href={fileHref(e.file)} target="_blank" rel="noreferrer">
                      {e.file}
                      <span className="pd-out" aria-hidden="true">{" ↗\uFE0E"}</span>
                    </a>
                  ) : (
                    <span className="pd-proofs__pending">{labels.pending}</span>
                  )}
                </td>
                <td className="pd-proofs__cmd" data-label={labels.command}>
                  {c.command && <Command text={c.command} />}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Command({ text }: { text: string }) {
  const { id } = useUiText();
  const [copied, setCopied] = useState(false);
  return (
    <span className="pd-proofs__command">
      <code><Breakable text={text} /></code>
      <button
        type="button"
        className="pd-proofs__copy"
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
