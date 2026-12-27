// /dev/cheque: every Cheque state side by side, light and dark, desktop and phone. Not linked, not indexed.
import { useEffect, useRef } from "react";
import { Cheque, type ChequeProps } from "../ui/Cheque.tsx";
import { MaturityRail } from "../ui/MaturityRail.tsx";
import { DemoClock } from "../ui/DemoClock.tsx";
import { net } from "../lib/net.ts";
import "./dev.css";

// Fixture values for the design check: the try page's story, nothing on chain.
const USDC = 10_000_000n;
const base: Omit<ChequeProps, "state"> = {
  number: 42,
  payee: "Ada",
  payer: "Northwind Studio",
  payerId: "GDXKQ7ZJ3YVHMPLW2N5RCTB6FS4AEU7KDWOXIG4NPSQHL3ZVMYR44XQ7",
  amount: 2000n * USDC,
  memo: "December invoice",
  dueDay: 30,
  contractId: net.contracts.cheque,
  writeTx: "7a3f0c1d9e8b7a6f5e4d3c2b1a0f9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b91c2",
};
/** Fixture rail: day 12 of 30, worth 1,993.12 if cashed now. */
const RAIL = { day: 12, term: 30, value: 19_931_200_000n };
const STATES: { title: string; props: ChequeProps; rail?: boolean }[] = [
  { title: "Draft", props: { ...base, state: "draft", number: undefined, writeTx: undefined } },
  { title: "Pending", props: { ...base, state: "pending", number: undefined, writeTx: undefined, ledger: 1_204_551 } },
  { title: "Locked, with its rail", props: { ...base, state: "locked" }, rail: true },
  { title: "Held by pool, with its rail", props: { ...base, state: "held", soldFor: 19_885_589_757n }, rail: true },
  { title: "Paid", props: { ...base, state: "paid", closeTx: "91be4d2c8a7f6e5d4c3b2a19f8e7d6c5b4a3f2e1d0c9b8a7f6e5d4c3b2a10a2c" } },
  { title: "Returned", props: { ...base, state: "returned", closeTx: "c3d40e1f2a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f8091a2b377ab" } },
  { title: "Lock rule: Locked without its write tx is drawn plain, never apricot", props: { ...base, state: "locked", writeTx: undefined } },
  { title: "Specimen: the landing page's fallback, intended Held by pool", props: { ...base, state: "held", specimen: true, soldFor: 19_885_589_757n } },
];

function useNoIndex() {
  useEffect(() => {
    const m = document.createElement("meta");
    m.name = "robots";
    m.content = "noindex, nofollow";
    document.head.appendChild(m);
    document.title = "Cheque states · Postdated (dev)";
    return () => m.remove();
  }, []);
}

/** One frame: every state stacked, in the theme the frame was asked for. */
function Frame({ theme }: { theme: "light" | "dark" }) {
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  return (
    <main className="dev-frame">
      {STATES.map((s) => (
        <section key={s.title} className="dev-state">
          <h2 className="dev-state__title">{s.title}</h2>
          <Cheque {...s.props} />
          {s.rail && (
            <MaturityRail
              day={RAIL.day}
              term={RAIL.term}
              value={RAIL.value}
              label="What the cheque is worth today"
              todayLabel={`Today, day ${RAIL.day}`}
              worthLabel="worth {amount} if cashed now"
              startLabel="day 0"
              dueLabel={`day ${RAIL.term} · face value`}
            />
          )}
        </section>
      ))}
    </main>
  );
}

function Sheet({ src, width, label }: { src: string; width: number; label: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const fit = () => {
    const doc = ref.current?.contentDocument;
    if (doc && ref.current) ref.current.style.height = `${doc.documentElement.scrollHeight}px`;
  };
  return (
    <figure className="dev-sheet">
      <figcaption className="dev-sheet__label">{label}</figcaption>
      <iframe ref={ref} src={src} title={label} width={width} onLoad={() => setTimeout(fit, 300)} />
    </figure>
  );
}

export function DevCheque() {
  useNoIndex();
  const frame = new URLSearchParams(location.search).get("frame");
  if (frame === "light" || frame === "dark") return <Frame theme={frame} />;
  return (
    <main className="dev-page">
      <header className="dev-page__head">
        <h1 className="dev-page__title">Cheque states</h1>
        <p className="dev-page__lede">Fixture data for checking the cheque and its rail against components.md. Nothing here is on chain.</p>
        <DemoClock label={`Demo clock · 1 day = ${net.daySeconds} s`} dayText={`day ${RAIL.day}`} />
      </header>
      <div className="dev-page__row">
        <Sheet src="/dev/cheque?frame=light" width={908} label="Light · cheque at 860px" />
        <Sheet src="/dev/cheque?frame=dark" width={908} label="Dark · cheque at 860px" />
      </div>
      <div className="dev-page__row">
        <Sheet src="/dev/cheque?frame=light" width={360} label="Light · 360px screen" />
        <Sheet src="/dev/cheque?frame=dark" width={360} label="Dark · 360px screen" />
      </div>
    </main>
  );
}
