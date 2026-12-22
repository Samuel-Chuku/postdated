import { useCallback, useMemo, useRef } from "react";
import { rosette, waveBand } from "./guilloche.ts";
import { short } from "../lib/format.ts";
import { useI18n } from "../i18n/index.tsx";
import { amountWords } from "../i18n/words.ts";
import { perforate } from "./perforate.ts";

/** pencil: a draft from the form, nothing on chain yet. ink: written on chain. */
export type ChequeInk = "blank" | "pencil" | "ink";

export interface ChequeProps {
  ink: ChequeInk;
  number?: string;
  payee?: string;
  payer?: string;
  amount?: bigint;
  memo?: string;
  dueDays?: number;
  /** Small print under the due line: the demo clock label, and the real due time once written. */
  dueClock: string;
  contractId: string;
  writtenHash?: string;
  refused?: { label: string };
  /** Sold to the pool: the amount paid to the receiver, already formatted. */
  cashed?: { paid: string };
  /** Settled on its due date: the word PAID is punched through it. */
  settled?: boolean;
}

/** The word PAID as punched holes, scaled to fit across the cheque's lower right. */
function Perforation({ word }: { word: string }) {
  const { holes, cols } = useMemo(() => perforate(word), [word]);
  const pitch = 13;
  const w = cols * pitch + pitch;
  return (
    <span className="perf" aria-hidden="true">
      <svg viewBox={`${-pitch / 2} ${-pitch * 2.5} ${w} ${pitch * 9.5}`}>
        {holes.map((h, i) => (
          <circle key={i} cx={h.x * pitch} cy={h.y * pitch} r={pitch * 0.36} className="perf__hole" style={{ animationDelay: `${(h.x * 7 + h.y * 3) * 4}ms` }} />
        ))}
      </svg>
    </span>
  );
}

function Background() {
  const art = useMemo(() => {
    const bands = [...waveBand(1000, 62, 9, 140, 7, 2.4), ...waveBand(1000, 372, 11, 170, 9, 2.2)];
    const rosettes = [
      // d well below R - r keeps each rosette's centre open, like an engraved ring.
      rosette(150, 236, 96, 37, 46, 1.25, 1600),
      rosette(150, 236, 84, 23, 50, 1.25, 1400),
      rosette(846, 210, 70, 31, 31, 1.35, 1400),
    ];
    return { bands, rosettes };
  }, []);
  return (
    <svg className="cheque__art" viewBox="0 0 1000 430" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <pattern id="microline" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(-32)">
          <line x1="0" y1="0" x2="0" y2="6" className="cheque__micro" />
        </pattern>
      </defs>
      <rect width="1000" height="430" fill="url(#microline)" />
      {art.bands.map((d, i) => (
        <path key={`b${i}`} d={d} className="cheque__band" />
      ))}
      {art.rosettes.map((d, i) => (
        <path key={`r${i}`} d={d} className={`cheque__rosette cheque__rosette--${i}`} />
      ))}
    </svg>
  );
}

/** The three E-13B control symbols, drawn, since no web font carries them. */
function Micr({ kind }: { kind: "transit" | "onus" | "amount" }) {
  return (
    <svg className="micr" viewBox="0 0 10 12" aria-hidden="true">
      {kind === "transit" && (
        <>
          <rect x="0" y="0" width="2.4" height="12" />
          <rect x="5" y="0" width="4.6" height="4.6" />
          <rect x="5" y="7.4" width="4.6" height="4.6" />
        </>
      )}
      {kind === "onus" && (
        <>
          <rect x="0" y="0" width="4" height="8" />
          <rect x="6" y="0" width="1.8" height="8" />
          <rect x="0" y="10" width="2.2" height="2" />
          <rect x="4" y="10" width="2.2" height="2" />
          <rect x="8" y="10" width="2" height="2" />
        </>
      )}
      {kind === "amount" && (
        <>
          <rect x="0" y="0" width="2.4" height="4.6" />
          <rect x="3.8" y="3.6" width="2.4" height="4.8" />
          <rect x="7.6" y="7.4" width="2.4" height="4.6" />
          <rect x="0" y="7.4" width="2.4" height="4.6" />
          <rect x="7.6" y="0" width="2.4" height="4.6" />
        </>
      )}
    </svg>
  );
}

function Hand({ ink, children, delay = 0, className = "" }: { ink: ChequeInk; children: React.ReactNode; delay?: number; className?: string }) {
  if (ink === "blank") return <span className={`hand hand--blank ${className}`} aria-hidden="true" />;
  // Keyed on ink, so the writing animation replays when pencil turns to ink.
  return (
    <span key={ink} className={`hand hand--${ink} ${className}`} style={{ "--write-delay": `${delay}ms` } as React.CSSProperties}>
      {children}
    </span>
  );
}

/** A windowed security thread: holographic foil that shifts colour as the cheque tilts. */
function Thread() {
  return (
    <span className="thread" aria-hidden="true">
      {Array.from({ length: 6 }, (_, i) => (
        <span key={i} className="thread__window" />
      ))}
    </span>
  );
}

const canTilt = () =>
  typeof matchMedia === "function" && matchMedia("(hover: hover) and (pointer: fine)").matches && !matchMedia("(prefers-reduced-motion: reduce)").matches;

export function Cheque(p: ChequeProps) {
  const { t, lang, money, days } = useI18n();
  const paper = useRef<HTMLDivElement>(null);
  const amountUnits = p.amount ?? 0n;
  const hasAmount = p.ink !== "blank" && p.amount !== undefined && p.amount > 0n;
  const micrAmount = amountUnits.toString().padStart(13, "0");
  const status = p.settled ? "settled" : p.cashed ? "cashed" : p.refused ? "refused" : p.ink === "ink" ? "written" : p.ink === "pencil" ? "draft" : "blank";
  const dueText = p.dueDays !== undefined ? days(p.dueDays, 1) : "";
  const label =
    status === "blank"
      ? t("cheque.ariaBlank")
      : status === "settled"
        ? t("cheque.ariaSettled", { id: p.number ?? "" })
      : status === "cashed"
        ? t("cheque.ariaCashed", { id: p.number ?? "" })
        : status === "refused"
        ? t("cheque.ariaRefused", { id: p.number ?? "" })
        : t(status === "written" ? "cheque.ariaWritten" : "cheque.ariaDraft", { id: p.number ?? "", amount: money(amountUnits), days: dueText });

  const onMove = useCallback((e: React.PointerEvent) => {
    const el = paper.current;
    if (!el || !canTilt()) return;
    const r = el.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    el.style.setProperty("--mx", x.toFixed(3));
    el.style.setProperty("--my", y.toFixed(3));
    el.style.setProperty("--ry", `${((x - 0.5) * 6).toFixed(2)}deg`);
    el.style.setProperty("--rx", `${((0.5 - y) * 5).toFixed(2)}deg`);
    el.dataset.tilt = "on";
  }, []);
  const onLeave = useCallback(() => {
    const el = paper.current;
    if (!el) return;
    for (const v of ["--ry", "--rx", "--mx", "--my"]) el.style.removeProperty(v);
    delete el.dataset.tilt;
  }, []);

  return (
    <figure className={`cheque cheque--${status}${p.cashed ? " has-cashed" : ""}${p.refused ? " has-refusal" : ""}`} aria-label={label} role="img" onPointerMove={onMove} onPointerLeave={onLeave}>
      <div className="cheque__paper" ref={paper}>
        <Background />
        <Thread />
        {p.ink !== "ink" && (
          <span className="cheque__specimen" aria-hidden="true">
            {p.ink === "blank" ? t("cheque.specimen") : t("cheque.draft")}
          </span>
        )}

        <div className="cheque__face" aria-hidden="true">
          <header className="cheque__head">
            <div className="cheque__issuer">
              <span className="cheque__brand">Postdated</span>
              <span className="cheque__drawn">{t("cheque.drawn", { id: short(p.contractId, 4) })}</span>
            </div>
            <div className="cheque__meta">
              <div className="cheque__no">
                <span className="cheque__label">{t("cheque.no")}</span>
                <span className="mono cheque__number">{p.number ? p.number.padStart(6, "0") : "––––––"}</span>
              </div>
              <div className="cheque__date">
                <span className="cheque__label">{t("cheque.due")}</span>
                <span className="cheque__line cheque__line--date">
                  <Hand ink={p.ink} delay={80}>
                    {dueText ? t("cheque.dueIn", { days: dueText }) : ""}
                  </Hand>
                </span>
              </div>
              <span className="cheque__clock">{p.dueClock}</span>
            </div>
          </header>

          <div className="cheque__pay">
            <span className="cheque__label cheque__label--stack">
              {t("cheque.payTo1")}
              <br />
              {t("cheque.payTo2")}
            </span>
            <span className="cheque__line cheque__line--payee">
              <Hand ink={p.ink} delay={220}>
                {p.payee ? `${t("cheque.payee")} · ${short(p.payee, 4)}` : t("cheque.payee")}
              </Hand>
            </span>
            <span className="cheque__box">
              <span className="cheque__ccy">{t("cheque.ccy")}</span>
              <span className="mono cheque__figure">{hasAmount ? money(amountUnits) : "        "}</span>
            </span>
          </div>

          <div className="cheque__words">
            <span className="cheque__line cheque__line--words">
              <Hand ink={p.ink} delay={360}>
                {hasAmount ? amountWords(amountUnits, lang) : ""}
              </Hand>
            </span>
            <span className="cheque__label">{t("cheque.ccy")}</span>
          </div>

          <div className="cheque__foot">
            <div className="cheque__memo">
              <span className="cheque__label">{t("cheque.memo")}</span>
              <span className="cheque__line cheque__line--memo">
                <Hand ink={p.ink} delay={520}>
                  {p.memo ?? ""}
                </Hand>
              </span>
            </div>
            <div className="cheque__sign">
              <span className="cheque__line cheque__line--sign">
                <Hand ink={p.ink} delay={660} className="hand--sign">
                  {p.payer ? short(p.payer, 4) : t("cheque.payer")}
                </Hand>
              </span>
              <span className="cheque__label">{t("cheque.signed")}</span>
            </div>
          </div>

          <div className="cheque__micr mono">
            <Micr kind="transit" />
            <span>{p.contractId.slice(0, 9)}</span>
            <Micr kind="transit" />
            <span className="cheque__micr-gap" />
            <span>{p.number ? p.number.padStart(6, "0") : "000000"}</span>
            <Micr kind="onus" />
            <span className="cheque__micr-gap" />
            <Micr kind="amount" />
            <span>{micrAmount}</span>
            <Micr kind="amount" />
          </div>
        </div>

        {p.ink === "ink" && p.writtenHash && (
          <span className="seal" aria-hidden="true">
            <svg viewBox="0 0 120 120">
              <defs>
                <path id="seal-ring" d="M60 60 m-44 0 a44 44 0 1 1 88 0 a44 44 0 1 1 -88 0" />
              </defs>
              <circle cx="60" cy="60" r="56" className="seal__rim" />
              <circle cx="60" cy="60" r="34" className="seal__rim seal__rim--inner" />
              <text className="seal__ring">
                <textPath href="#seal-ring" startOffset="0" textLength="272" lengthAdjust="spacingAndGlyphs">
                  {t("cheque.seal", { tx: p.writtenHash.slice(0, 6).toUpperCase() })}
                </textPath>
              </text>
              <path d="M44 61 l11 11 l22 -25" className="seal__tick" />
            </svg>
          </span>
        )}

        {p.refused && !p.cashed && (
          <span className="stamp" aria-hidden="true">
            <svg viewBox="0 0 360 150">
              <defs>
                <filter id="stamp-ink" x="-5%" y="-5%" width="110%" height="110%">
                  <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" result="noise" />
                  <feColorMatrix in="noise" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.5 1.45" result="speckle" />
                  <feComposite in="SourceGraphic" in2="speckle" operator="in" result="inked" />
                  <feTurbulence type="turbulence" baseFrequency="0.035" numOctaves="2" seed="3" result="warp" />
                  <feDisplacementMap in="inked" in2="warp" scale="3.2" />
                </filter>
              </defs>
              <g filter="url(#stamp-ink)" className="stamp__ink">
                <rect x="6" y="6" width="348" height="138" rx="10" className="stamp__frame" />
                <rect x="15" y="15" width="330" height="120" rx="6" className="stamp__frame stamp__frame--thin" />
                <text x="180" y="86" textAnchor="middle" textLength="300" lengthAdjust="spacingAndGlyphs" className="stamp__word">
                  {t("cheque.stamp")}
                </text>
                <text x="180" y="118" textAnchor="middle" className="stamp__why">
                  {p.refused.label.toUpperCase()}
                </text>
              </g>
            </svg>
          </span>
        )}
        {p.cashed && (
          <span className="endorse" aria-hidden="true">
            <svg viewBox="0 0 360 120">
              <defs>
                <filter id="endorse-ink" x="-5%" y="-5%" width="110%" height="110%">
                  <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="11" result="noise" />
                  <feColorMatrix in="noise" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.5 1.5" result="speckle" />
                  <feComposite in="SourceGraphic" in2="speckle" operator="in" result="inked" />
                  <feTurbulence type="turbulence" baseFrequency="0.035" numOctaves="2" seed="5" result="warp" />
                  <feDisplacementMap in="inked" in2="warp" scale="2.6" />
                </filter>
              </defs>
              <g filter="url(#endorse-ink)" className="stamp__ink">
                <rect x="5" y="5" width="350" height="110" rx="55" className="stamp__frame endorse__frame" />
                <text x="180" y="63" textAnchor="middle" textLength="292" lengthAdjust="spacingAndGlyphs" className="endorse__word">
                  {t("cheque.cashed")}
                </text>
                <text x="180" y="92" textAnchor="middle" textLength="250" lengthAdjust="spacingAndGlyphs" className="stamp__why">
                  {t("cheque.cashedTo", { amount: p.cashed.paid })}
                </text>
              </g>
            </svg>
          </span>
        )}
        {p.settled && <Perforation word={t("cheque.paid")} />}
        <span className="cheque__sheen" aria-hidden="true" />
      </div>
    </figure>
  );
}
