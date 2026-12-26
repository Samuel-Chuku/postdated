// Try the quote (D1): the Cash now price for any amount and term, from the SDK's pricing (the contract's
// own maths, checked against the spec's vector). It plays itself once when it scrolls into view, then the
// visitor takes over. Nothing is signed here: Cash now opens /try.
import { useEffect, useRef, useState } from "react";
import { priceFor } from "@postdated/sdk";
import { Breakdown } from "../ui/Breakdown.tsx";
import { Button } from "../ui/Button.tsx";
import { Notice } from "../ui/Notice.tsx";
import { formatUsdc } from "../ui/money.ts";
import { useUiText } from "../ui/text.tsx";
import { useI18n } from "../i18n/index.tsx";
import { net } from "../lib/net.ts";

const USDC = 10_000_000n;
const MAX = 10_000n * USDC; // the pool's max_cheque
const DAYS = [7, 14, 30, 60, 90];
const CANCEL_TEST = "https://github.com/Samuel-Chuku/postdated/blob/main/tests/acceptance/tests/cheque.rs#L68";
const reduce = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export function QuoteWidget({ terms }: { terms?: { rateBps: number; feeBps: number } }) {
  const { t, parseMoney, duration } = useI18n();
  const ui = useUiText();
  const fig = (u: bigint) => formatUsdc(u, ui.group, ui.decimal);
  const [text, setText] = useState("");
  const [days, setDays] = useState<number | undefined>();
  const [refused, setRefused] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [played, setPlayed] = useState(false);
  const panel = useRef<HTMLDivElement>(null);

  const rateBps = terms?.rateBps ?? 700;
  const feeBps = terms?.feeBps ?? 1000;
  const units = parseMoney(text);
  const valid = units !== undefined && units >= USDC && units <= MAX;
  const q = valid && days !== undefined ? priceFor(units!, days, rateBps, feeBps) : undefined;
  const rate = `${(rateBps / 100).toFixed(2).replace(".", ui.decimal)}%`;

  // M7′: plays itself once at 40% visible; reduced motion shows the end state at once.
  const play = async () => {
    const wait = (ms: number) => new Promise((r) => setTimeout(r, reduce() ? 0 : ms));
    setPlaying(true);
    setRefused(false);
    setDays(undefined);
    setText("");
    const target = fig(2000n * USDC);
    for (let i = 1; i <= target.length; i++) {
      setText(target.slice(0, i));
      await wait(70);
    }
    await wait(500);
    setDays(30);
    await wait(1200);
    setRefused(true);
    await wait(400);
    setPlaying(false);
    setPlayed(true);
  };
  useEffect(() => {
    const el = panel.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      ([e]) => {
        if (!e?.isIntersecting) return;
        obs.disconnect();
        void play();
      },
      { threshold: 0.4 },
    );
    obs.observe(el);
    return () => obs.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="pd-quote" ref={panel}>
      <div className="pd-quote__inputs" inert={playing || undefined}>
        <label className="pd-quote__field">
          <span className="pd-quote__label">{t("landing.quote.amount")}</span>
          <span className="pd-quote__input">
            <input
              inputMode="decimal"
              autoComplete="off"
              value={text}
              placeholder={fig(2000n * USDC)}
              onChange={(e) => {
                setText(e.target.value);
                setRefused(false);
              }}
              aria-invalid={text !== "" && !valid}
            />
            <span className="pd-quote__unit">USDC</span>
          </span>
          {text !== "" && !valid && <span className="pd-quote__help is-error">{t("landing.quote.invalid")}</span>}
        </label>
        <div className="pd-quote__field">
          <span className="pd-quote__label" id="pd-quote-days">
            {t("landing.quote.days")}
          </span>
          <div className="pd-quote__days" role="radiogroup" aria-labelledby="pd-quote-days">
            {DAYS.map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={days === n}
                className={`pd-quote__day${days === n ? " is-on" : ""}`}
                onClick={() => {
                  setDays(n);
                  setRefused(false);
                }}
              >
                {n}
              </button>
            ))}
          </div>
          {days !== undefined && <span className="pd-quote__help">{t("landing.quote.help", { n: days, time: duration(days * net.daySeconds) })}</span>}
        </div>
        <div className="pd-quote__actions">
          <Button href="/try" arrow>
            {t("landing.quote.cash")}
          </Button>
          <Button kind="outline" onClick={() => setRefused(true)} disabled={!valid} reason={t("landing.quote.invalid")}>
            {t("landing.quote.cancel")}
          </Button>
        </div>
        {played && !playing && (
          <Button kind="quiet" onClick={() => void play()}>
            {t("landing.quote.again")}
          </Button>
        )}
      </div>

      <div className="pd-quote__result" aria-live="polite">
        {q ? (
          <Breakdown
            big
            label={t("quote.label")}
            rows={[
              { label: t("quote.face", { day: days! }), units: units! },
              { label: t("quote.discount", { days: days!, rate }), units: -q.discount },
            ]}
            total={{ label: t("quote.receive"), units: q.price }}
            note={t("quote.note", { keep: fig(q.savers), fee: fig(q.fee) })}
          />
        ) : (
          <p className="pd-quote__empty">{t("landing.quote.note")}</p>
        )}
        {refused && valid && (
          <Notice
            kind="refused"
            title={t("notice.refused")}
            foot={
              <>
                error 5 · NotHolder ·{" "}
                <a href={CANCEL_TEST} target="_blank" rel="noreferrer">
                  test payer_cannot_cancel_a_cheque <span className="pd-out" aria-hidden="true">{"↗\uFE0E"}</span>
                </a>
              </>
            }
          >
            {t("notice.cancelRefused", { amount: fig(units!) })}
          </Notice>
        )}
        {q && <p className="pd-quote__terms">{t("landing.quote.terms", { rate, fee: `${feeBps / 100}%` })}</p>}
      </div>
    </div>
  );
}
