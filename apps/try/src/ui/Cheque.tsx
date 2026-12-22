import { Figure } from "./Figure.tsx";
import { Id, shortId, explorerUrl } from "./Id.tsx";
import { GUILLOCHE } from "./guilloche.ts";
import { formatUsdc, groupThousands } from "./money.ts";
import { amountInWords } from "./words.ts";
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
}

const STATE_WORD: Record<ChequeState, string> = {
  draft: "DRAFT",
  pending: "PENDING",
  locked: "LOCKED",
  held: "HELD BY POOL",
  paid: "PAID",
  returned: "RETURNED",
};

const SPOKEN: Record<ChequeState, string> = {
  draft: "draft, not on chain",
  pending: "pending, waiting for the ledger",
  locked: "locked",
  held: "held by the Cash now pool",
  paid: "paid",
  returned: "returned to the payer",
};

/**
 * The look a cheque may take. Anything past Pending needs its id and write tx on screen;
 * without them it is Pending, whatever the app believes. A specimen is always drawn as a Draft.
 */
export function shownState(p: Pick<ChequeProps, "state" | "number" | "writeTx" | "specimen">): ChequeState {
  if (p.specimen) return "draft";
  if (p.state === "draft" || p.state === "pending") return p.state;
  return p.number !== undefined && p.number !== "" && p.writeTx ? p.state : "pending";
}

const chequeNo = (n: ChequeProps["number"]) => (n === undefined || n === "" ? undefined : String(n).padStart(4, "0"));

export function Cheque(p: ChequeProps) {
  const look = shownState(p);
  const onChain = look !== "draft" && look !== "pending";
  const no = onChain || look === "pending" ? chequeNo(p.number) : undefined;
  // The stub tears when the pool holds it: on chain, or as the intended state of a specimen.
  const torn = (look === "held" || (p.specimen && p.state === "held")) && p.soldFor !== undefined;
  const label = `Cheque ${no ? Number(no) : "draft"}: ${formatUsdc(p.amount)} USDC to ${p.payee} from ${p.payer}, pay on day ${p.dueDay}, ${p.specimen ? `specimen, not on chain` : SPOKEN[look]}`;

  return (
    <div className="pd-cheque-wrap">
      {torn && (
        <p className="pd-cheque__sold">
          Sold to the pool for <Figure units={p.soldFor!} size="small" tab={false} unit={false} />
        </p>
      )}
      <article className={`pd-cheque pd-cheque--${look}${torn ? " is-torn" : ""}`} aria-label={label}>
        <div className="pd-cheque__stub" aria-hidden="true">
          <span className="pd-cheque__stubno">No. {no ?? "—"}</span>
          <span>To {p.payee}</span>
          {torn ? (
            <span className="pd-cheque__stubsold">
              Sold to pool for
              <Figure units={p.soldFor!} size="sm" unit={false} />
            </span>
          ) : (
            <span>Due day {p.dueDay}</span>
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
              <p className="pd-cheque__brand">POSTDATED</p>
              <p className="pd-cheque__net">Stellar testnet</p>
            </div>
            <div className="pd-cheque__date">
              <p className="pd-cheque__no">No. {no ?? "—"}</p>
              <p>
                <span className="pd-cheque__label">Pay on</span> <span className="pd-cheque__day pd-num">day {p.dueDay}</span>{" "}
                <span className="pd-cheque__demo">(demo)</span>
              </p>
            </div>
          </div>

          <p className="pd-cheque__label">PAY TO THE ORDER OF</p>

          <div className="pd-cheque__payee">
            <p className="pd-cheque__name">{p.payee}</p>
            <p className="pd-cheque__box">
              <Figure units={p.amount} size="cheque" />
            </p>
          </div>

          <p className="pd-cheque__words">{amountInWords(p.amount)}</p>

          <div className="pd-cheque__foot">
            <p className="pd-cheque__memo">
              <span className="pd-cheque__label">MEMO</span> <span className="pd-cheque__memotext">{p.memo || "\u00a0"}</span>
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
  ) : p.look === "pending" ? (
    <>PENDING{p.ledger ? <> · LEDGER {groupThousands(BigInt(p.ledger))}</> : null}</>
  ) : (p.look === "paid" || p.look === "returned") && p.closeTx ? (
    <>
      {STATE_WORD[p.look]} · TX <MicrLink kind="tx" value={p.closeTx} />
    </>
  ) : (
    STATE_WORD[p.look]
  );
  return (
    <p className="pd-cheque__micr">
      <span className="pd-cheque__micrids">
        <span>
          <span className="pd-cheque__micrlabel">CHEQUE</span> {p.no ?? "—"}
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
