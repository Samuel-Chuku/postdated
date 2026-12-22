// The words and number marks the shared components need, in the page's language.
// English by default, so a component works with no provider (the dev route, tests).
import { createContext, useContext } from "react";
import { amountInWords } from "./words.ts";
import type { ChequeState } from "./Cheque.tsx";

export interface UiText {
  /** Thousands and decimal marks for Figures. */
  group: string;
  decimal: string;
  words: (units: bigint) => string;
  cheque: {
    brand: string;
    network: string;
    payTo: string;
    memo: string;
    payOn: string;
    demo: string;
    no: string;
    to: (name: string) => string;
    due: (n: number) => string;
    day: (n: number) => string;
    soldStub: string;
    soldLine: string;
    aria: (v: { no: string; amount: string; payee: string; payer: string; day: number; state: string }) => string;
    draftNo: string;
    states: Record<ChequeState | "specimen", string>;
  };
  id: {
    copy: string;
    copied: string;
    opens: (kind: "account" | "contract" | "tx", value: string) => string;
  };
}

export const EN_TEXT: UiText = {
  group: ",",
  decimal: ".",
  words: amountInWords,
  cheque: {
    brand: "POSTDATED",
    network: "Stellar testnet",
    payTo: "Pay to the order of",
    memo: "Memo",
    payOn: "Pay on",
    demo: "(demo)",
    no: "No.",
    to: (name) => `To ${name}`,
    due: (n) => `Due day ${n}`,
    day: (n) => `day ${n}`,
    soldStub: "Sold to pool for",
    soldLine: "Sold to the pool for",
    aria: (v) => `Cheque ${v.no}: ${v.amount} USDC to ${v.payee} from ${v.payer}, pay on day ${v.day}, ${v.state}`,
    draftNo: "draft",
    states: {
      draft: "draft, not on chain",
      pending: "pending, waiting for the ledger",
      locked: "locked",
      held: "held by the Cash now pool",
      paid: "paid",
      returned: "returned to the payer",
      specimen: "specimen, not on chain",
    },
  },
  id: {
    copy: "Copy",
    copied: "Copied",
    opens: (kind, value) => `${kind === "tx" ? "transaction" : kind} ${value}, opens the explorer`,
  },
};

const Ctx = createContext<UiText>(EN_TEXT);
export const UiTextProvider = Ctx.Provider;
export const useUiText = () => useContext(Ctx);
