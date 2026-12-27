import { Figure } from "./Figure.tsx";
import { Id, shortId, explorerUrl } from "./Id.tsx";
import { GUILLOCHE } from "./guilloche.ts";
import { formatUsdc, groupThousands } from "./money.ts";
import { useUiText } from "./text.tsx";
import "./cheque.css";

/** What the app believes. `held` is Locked with the pool as holder: five looks, six states. */
export type ChequeState = "draft" | "pending" | "locked" | "held" | "paid" | "returned";

export interface ChequeProps {
  state: ChequeState;
  /** The cheque's id on the contract. */
  number?: bigint | number | string;
  payee: string;
  payer: string;
  payerId?: string;
  amount: bigint;
  memo?: string;
  /** Due date as a demo-clock day number. */
  dueDay: number;
  contractId: string;
  /** The transaction that wrote it. With `number`, the precondition for any on-chain state. */
  writeTx?: string;
  /** Pending: the ledger it was submitted in, once known. */
  ledger?: number;
  /** Paid: the settle tx. Returned: the release tx. */
  closeTx?: string;
  /** Held by pool: what the pool paid the holder. */
  soldFor?: bigint;
  /** Not on chain: drawn as a Draft, the MICR line says SPECIMEN and the intended state. */
  specimen?: boolean;
  /** Link the cheque number to its page (/cheques/:id). */
  linkNumber?: boolean;
}

const STATE_WORD: Record<ChequeState, string> = {
  draft: "DRAFT",
  pending: "PENDING",
  locked: "LOCKED",
  held: "HELD BY POOL",
  paid: "PAID",
  returned: "RETURNED",
};

/**
 * The look a cheque may take. Anything past Pending needs its id and write tx on screen;
 * without them it is drawn as Pending, whatever the app believes. A specimen is always drawn as a Draft.
 */
export function shownState(p: Pick<ChequeProps, "state" | "number" | "writeTx" | "specimen">): ChequeState {
  if (p.specimen) return "draft";
  if (p.state === "draft" || p.state === "pending") return p.state;
  return p.number !== undefined && p.number !== "" && p.writeTx ? p.state : "pending";
}

/** The state in words. A numbered cheque older than testnet's event history has no write tx to show: drawn plain, still named truly. */
const wordState = (p: Pick<ChequeProps, "state" | "number">, look: ChequeState): ChequeState =>
  look === "pending" && p.state !== "draft" && p.number !== undefined && p.number !== "" ? p.state : look;

const chequeNo = (n: ChequeProps["number"]) => (n === undefined || n === "" ? undefined : String(n).padStart(4, "0"));

export function Cheque(p: ChequeProps) {
  const ui = useUiText();
  const tx = ui.cheque;
  const look = shownState(p);
  const onChain = look !== "draft" && look !== "pending";
  const no = onChain || look === "pending" ? chequeNo(p.number) : undefined;
  // The stub tears when the pool holds it: on chain, or as the intended state of a specimen.
  const torn = (look === "held" || (p.specimen && p.state === "held")) && p.soldFor !== undefined;
  const label = tx.aria({
    no: no ? String(Number(no)) : tx.draftNo,
    amount: formatUsdc(p.amount, ui.group, ui.decimal),
    payee: p.payee,
    payer: p.payer,
    day: p.dueDay,
    state: p.specimen ? tx.states.specimen : tx.states[wordState(p, look)],
  });

  return (
    <div className="pd-cheque-wrap">
      {torn && (
        <p className="pd-cheque__sold">
          {tx.soldLine} <Figure units={p.soldFor!} size="small" tab={false} unit={false} />
        </p>
      )}
      <article className={`pd-cheque pd-cheque--${look}${torn ? " is-torn" : ""}`} aria-label={label}>
        <div className="pd-cheque__stub" aria-hidden="true">
          <span className="pd-cheque__stubno">{tx.no} {no ?? "—"}</span>
          <span>{tx.to(p.payee)}</span>
          {torn ? (
            <span className="pd-cheque__stubsold">
              {tx.soldStub}
              <Figure units={p.soldFor!} size="sm" tab unit={false} />
            </span>
          ) : (
            <span>{tx.due(p.dueDay)}</span>
          )}
        </div>

        <div className="pd-cheque__face">
          {(look === "locked" || look === "held" || look === "paid" || look === "returned") && (
            <svg className="pd-cheque__guilloche" viewBox="0 0 480 96" preserveAspectRatio="none" aria-hidden="true">
              <path d={GUILLOCHE} fill="none" strokeWidth="0.6" vectorEffect="non-scaling-stroke" />
            </svg>
          )}

          <div className="pd-cheque__head">
            <div>
              <p className="pd-cheque__brand">{tx.brand}</p>
              <p className="pd-cheque__net">{tx.network}</p>
            </div>
            <div className="pd-cheque__date">
              <p className="pd-cheque__no">{tx.no} {no ?? "—"}</p>
              <p>
                <span className="pd-cheque__label">{tx.payOn}</span> <span className="pd-cheque__day pd-num">{tx.day(p.dueDay)}</span>{" "}
                <span className="pd-cheque__demo">{tx.demo}</span>
              </p>
            </div>
          </div>

          <p className="pd-cheque__label">{tx.payTo}</p>

          <div className="pd-cheque__payee">
            <p className="pd-cheque__name">{p.payee}</p>
            <p className="pd-cheque__box">
              <Figure units={p.amount} size="cheque" />
            </p>
          </div>

          <p className="pd-cheque__words">{ui.words(p.amount)}</p>

          <div className="pd-cheque__foot">
            <p className="pd-cheque__memo">
              <span className="pd-cheque__label">{tx.memo}</span> <span className="pd-cheque__memotext">{p.memo || "\u00a0"}</span>
            </p>
            <div className="pd-cheque__sign">
              <p className="pd-cheque__signer">{p.payer}</p>
              {p.payerId && <Id value={p.payerId} kind="account" copy={false} className="pd-cheque__signid" />}
            </div>
          </div>

          <Micr {...p} look={look} no={no} />
        </div>
      </article>
    </div>
  );
}

function Micr(p: ChequeProps & { look: ChequeState; no?: string }) {
  const state = p.specimen ? (
    <>SPECIMEN · {p.state === "draft" ? "NOT ON CHAIN" : STATE_WORD[p.state]}</>
  ) : wordState(p, p.look) === "pending" ? (
    <>PENDING{p.ledger ? <> · LEDGER {groupThousands(BigInt(p.ledger))}</> : null}</>
  ) : (p.state === "paid" || p.state === "returned") && p.closeTx ? (
    <>
      {STATE_WORD[p.state]} · TX <MicrLink kind="tx" value={p.closeTx} />
    </>
  ) : (
    STATE_WORD[wordState(p, p.look)]
  );
  return (
    <p className="pd-cheque__micr">
      <span className="pd-cheque__micrids">
        <span>
          <span className="pd-cheque__micrlabel">CHEQUE</span>{" "}
          {p.linkNumber && p.no && p.number !== undefined ? <a href={`/cheques/${String(p.number)}`}>{p.no}</a> : (p.no ?? "—")}
        </span>
        <span aria-hidden="true">·</span>
        <span>
          <span className="pd-cheque__micrlabel">CONTRACT</span> <MicrLink kind="contract" value={p.contractId} />
        </span>
        {p.writeTx && !p.specimen && (
          <>
            <span aria-hidden="true">·</span>
            <span>
              <span className="pd-cheque__micrlabel">WRITE TX</span> <MicrLink kind="tx" value={p.writeTx} />
            </span>
          </>
        )}
      </span>
      <span className="pd-cheque__state">{state}</span>
    </p>
  );
}

function MicrLink({ kind, value }: { kind: "contract" | "tx"; value: string }) {
  return (
    <a href={explorerUrl(kind, value)} target="_blank" rel="noreferrer" title={value} aria-label={`${kind === "tx" ? "transaction" : "contract"} ${value}, opens the explorer`}>
      {shortId(value)} <span className="pd-out" aria-hidden="true">{"↗\uFE0E"}</span>
    </a>
  );
}
