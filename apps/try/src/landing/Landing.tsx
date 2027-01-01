// /: the landing page. Its job is to show the product working: the cheque crosses from the green field onto
// the page, the Cash now quote sits right under it, and every hash is real testnet data or marked SPECIMEN.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CircleCheck, FileSignature, ReceiptText } from "lucide-react";
import type { Drill, RecentCheque } from "@postdated/sdk";
import { Button } from "../ui/Button.tsx";
import { Cheque, type ChequeProps } from "../ui/Cheque.tsx";
import { CostLedger, type CostRow } from "../ui/CostLedger.tsx";
import { DemoClock } from "../ui/DemoClock.tsx";
import { Figure } from "../ui/Figure.tsx";
import { Id, shortId } from "../ui/Id.tsx";
import { Ladder } from "../ui/Ladder.tsx";
import { MaturityRail } from "../ui/MaturityRail.tsx";
import { Notice } from "../ui/Notice.tsx";
import { PoolPanel } from "../ui/PoolPanel.tsx";
import { LanguagePicker, Wordmark } from "../ui/Shell.tsx";
import { useThemeChoice, type ThemeChoice } from "../ui/theme.ts";
import { LANGS, useI18n, type Key } from "../i18n/index.tsx";
import { useChainNow } from "../lib/hooks.ts";
import { net } from "../lib/net.ts";
import costs from "../content/costs.json";
import sources from "../content/sources.json";
import claims from "../generated/claims.json";
import { AgentPulse } from "../agent/AgentPulse.tsx";
import { DrillReplay } from "../agent/DrillReplay.tsx";
import { useRecordLine } from "../agent/AgentHistory.tsx";
import { RECORDED, replayable, useAgentRecord, useOnScreen } from "../agent/useAgent.ts";
import { QuoteWidget } from "./QuoteWidget.tsx";
import { useLanding } from "./useLanding.ts";
import "./landing.css";

const USDC = 10_000_000n;
/** The spec's test vector: 2,000 due in 30 days at 7% pays 1,988.5589757. Specimens only. */
const SPECIMEN_FACE = 2000n * USDC;
const SPECIMEN_PRICE = 19_885_589_757n;
const SPECIMEN_DAYS = 30;
const CANCEL_TEST = `${sources.repo}/blob/main/tests/acceptance/tests/cheque.rs#L68`;
/** The testnet run where one tab paid for 200 requests, from proofs.json. */
const TAB_TX = claims.find((c) => c.id === "agent-tab")?.evidence.tx;
const OUT = <span className="pd-out" aria-hidden="true">{" ↗\uFE0E"}</span>;
const reduce = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Replace {link} in a sentence with a link. */
function linked(text: string, label: string, href: string): ReactNode {
  const [before, after] = text.split("{link}");
  return (
    <>
      {before}
      <a href={href} target="_blank" rel="noreferrer">
        {label}
      </a>
      {after}
    </>
  );
}

/** M4 (sections rise in once) and M5 (the header hides on scroll down, returns on scroll up). */
function useLandingMotion() {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const els = [...document.querySelectorAll<HTMLElement>("[data-reveal]")];
    if (reduce()) {
      els.forEach((el) => el.classList.add("is-in"));
      return;
    }
    const io = new IntersectionObserver(
      (es) => {
        for (const e of es)
          if (e.isIntersecting) {
            e.target.classList.add("is-in");
            io.unobserve(e.target);
          }
      },
      { rootMargin: "0px 0px -12% 0px" },
    );
    els.forEach((el) => io.observe(el));
    let last = scrollY;
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        const y = scrollY;
        setHidden(y > 120 && y > last);
        last = y;
        ticking = false;
      });
    };
    addEventListener("scroll", onScroll, { passive: true });
    return () => {
      io.disconnect();
      removeEventListener("scroll", onScroll);
    };
  }, []);
  return hidden;
}

/** M16: which of the How it works steps is crossing the middle of the viewport. */
function usePinnedStep(count: number) {
  const [step, setStep] = useState(0);
  const refs = useRef<(HTMLElement | null)[]>([]);
  useEffect(() => {
    const obs = new IntersectionObserver(
      (es) => {
        for (const e of es) if (e.isIntersecting) setStep(Number((e.target as HTMLElement).dataset.step));
      },
      { rootMargin: "-45% 0px -45% 0px" },
    );
    refs.current.slice(0, count).forEach((el) => el && obs.observe(el));
    return () => obs.disconnect();
  }, [count]);
  return { step, refs };
}

function AgentSection() {
  const { t } = useI18n();
  const ref = useRef<HTMLElement>(null);
  const { record, failed } = useAgentRecord(useOnScreen(ref));
  const line = useRecordLine(record);
  // The first drill found stays up: a newer one mustn't cut a replay short.
  const [drill, setDrill] = useState<Drill>();
  useEffect(() => {
    if (!drill && (record || failed)) setDrill(record?.drills.find(replayable) ?? RECORDED);
  }, [drill, record, failed]);
  return (
    <section className="pd-lsec" id="agent" data-reveal ref={ref}>
      <div className="pd-savers">
        <div className="pd-savers__text">
          <p className="pd-eyebrow">{t("landing.agent.eyebrow")}</p>
          <h2 className="pd-lsec__title">{t("landing.agent.title")}</h2>
          <p className="pd-lsec__body">{t("landing.agent.text")}</p>
          <p className="pd-lsec__body">{t("landing.agent.limits")}</p>
          <Button kind="outline" href="/pool#agent">
            {t("landing.agent.cta")}
          </Button>
        </div>
        <div className="pd-savers__panel pd-lagent">
          <AgentPulse />
          {drill ? <DrillReplay drill={drill} /> : <p className="pd-lsec__note">{t("agent.history.reading")}</p>}
          {line && <p className="pd-lsec__note">{line}</p>}
        </div>
      </div>
    </section>
  );
}

/** What an allowance lets the visitor's own AI agent do, step by step. */
function YourAgentSection() {
  const { t } = useI18n();
  return (
    <section className="pd-lsec" id="your-agent" data-reveal>
      <div className="pd-savers">
        <div className="pd-savers__text">
          <p className="pd-eyebrow">{t("landing.yours.eyebrow")}</p>
          <h2 className="pd-lsec__title">{t("landing.yours.title")}</h2>
          <p className="pd-lsec__body">{t("landing.yours.text")}</p>
          <Button kind="outline" href="/agent">
            {t("landing.yours.cta")}
          </Button>
        </div>
        <div className="pd-savers__panel">
          <ul className="pd-lyours">
            {([["s1", FileSignature], ["s2", CircleCheck], ["s3", ReceiptText]] as const).map(([k, Icon]) => (
              <li key={k}>
                <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
                <div>
                  <h3 className="pd-lyours__title">{t(`landing.yours.${k}t`)}</h3>
                  <p className="pd-lyours__text">{t(`landing.yours.${k}`)}</p>
                </div>
              </li>
            ))}
          </ul>
          {TAB_TX && (
            <p className="pd-lsec__note pd-lyours__proof">
              {t("landing.yours.proof")} <Id value={TAB_TX} kind="tx" copy={false} />
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

export function Landing() {
  const { t, lang, setLang } = useI18n();
  const { now } = useChainNow();
  const d = useLanding();
  useEffect(() => {
    document.title = t("landing.meta");
  }, [t]);
  const hidden = useLandingMotion();
  const { step, refs } = usePinnedStep(3);
  const ds = net.daySeconds;
  const reading = d.recent === undefined;

  const specimen = (state: "draft" | "locked" | "held" | "paid"): ChequeProps => ({
    state,
    specimen: true,
    payee: t("names.receiver"),
    payer: t("names.payer"),
    amount: SPECIMEN_FACE,
    memo: t("cheque.defaultMemo"),
    dueDay: SPECIMEN_DAYS,
    contractId: net.contracts.cheque,
    soldFor: state === "held" ? SPECIMEN_PRICE : undefined,
  });
  /** A real cheque: names are its addresses, days count from when it was written. */
  const real = (r: RecentCheque, state: "locked" | "held" | "paid"): ChequeProps => ({
    state,
    number: r.cheque.id.toString(),
    payee: shortId(r.payee || r.cheque.holder),
    payer: shortId(r.cheque.payer),
    payerId: r.cheque.payer,
    amount: BigInt(r.cheque.amount),
    memo: r.cheque.memo,
    dueDay: Math.round((Number(r.cheque.due) - r.writtenAt) / ds),
    contractId: net.contracts.cheque,
    writeTx: r.writeTx,
    closeTx: r.closeTx,
    soldFor: r.soldFor,
  });

  const open = d.pick("open");
  const held = d.pick("held");
  const paid = d.pick("settled");
  const hero = open ? real(open, "locked") : specimen("draft");
  const heroDay = open ? Math.max(0, Math.min(hero.dueDay, Math.floor((now - open.writtenAt) / ds))) : undefined;
  const story: { title: string; text: string; cheque: ChequeProps }[] = [
    { title: t("landing.how.s1t"), text: t("landing.how.s1"), cheque: open ? real(open, "locked") : specimen("locked") },
    { title: t("landing.how.s2t"), text: t("landing.how.s2"), cheque: held ? real(held, "held") : specimen("held") },
    { title: t("landing.how.s3t"), text: t("landing.how.s3"), cheque: paid ? real(paid, "paid") : specimen("paid") },
  ];

  const rows: CostRow[] = costs.rows.map((r) => {
    const tr = (r as { i18n?: Record<string, { name: string; cost: string }> }).i18n?.[lang];
    return { ...r, name: tr?.name ?? r.name, cost: tr?.cost ?? r.cost };
  });
  const pct = (n: number) => `${new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(n)}%`;

  // The ladder lists the pool's cheques this read found; "In cheques" takes the lock colour only when
  // every cheque it counts is on the ladder.
  const ladder = (d.recent ?? [])
    .filter((r) => r.cheque.status === 0 && r.cheque.holder === net.contracts.pool)
    .map((r) => ({ id: r.cheque.id.toString(), dueIn: Math.max(0, (Number(r.cheque.due) - now) / ds), amount: BigInt(r.cheque.amount) }));
  const rate = d.terms ? `${(d.terms.rateBps / 100).toFixed(2)}%` : undefined;
  const inCheques = d.pool ? BigInt(d.pool.cost) + BigInt(d.pool.accrued) : undefined;

  // Receipts from one real cheque that was written, cashed now and settled; specimens otherwise.
  const r = d.pick("receipts");
  const due = r ? Math.round((Number(r.cheque.due) - r.writtenAt) / ds) : SPECIMEN_DAYS;
  const receipts: { head: string; title: string; units?: bigint; lock?: boolean; out: ReactNode }[] = [
    { head: "WRITE", title: t("landing.proof.write"), units: r ? BigInt(r.cheque.amount) : SPECIMEN_FACE, lock: !!r, out: <>{t("landing.proof.writeOut")}{r && <> · <Id value={r.writeTx} kind="tx" copy={false} /></>}</> },
    {
      head: "RELEASE",
      title: t("landing.proof.cancel"),
      out: (
        <span className="pd-receipt__no">
          {t("landing.proof.cancelOut")} ·{" "}
          <a href={CANCEL_TEST} target="_blank" rel="noreferrer">
            {t("landing.proof.test")}
            {OUT}
          </a>
        </span>
      ),
    },
    { head: "CASH_NOW", title: t("landing.proof.cash"), units: r?.soldFor ?? SPECIMEN_PRICE, out: <>{t("landing.proof.cashOut")}{r?.cashTx && <> · <Id value={r.cashTx} kind="tx" copy={false} /></>}</> },
    { head: "SETTLE", title: t("landing.proof.settle"), units: r ? BigInt(r.cheque.amount) : SPECIMEN_FACE, out: <>{t("landing.proof.settleOut")}{r?.closeTx && <> · <Id value={r.closeTx} kind="tx" copy={false} /></>}</> },
  ];

  const [choice, setChoice] = useThemeChoice();
  const themes: ThemeChoice[] = ["system", "light", "dark"];
  const [line2a, line2b] = t("landing.line2").split("{key}");

  return (
    <div className="pd-landing">
      {/* Landing header: over the hero, fixed after 120 px, hides on scroll down (M5). */}
      <header className={`pd-lhead pd-field${hidden ? " is-hidden" : ""}`}>
        <div className="pd-lhead__inner">
          <Wordmark label={t("shell.home")} />
          <nav className="pd-lhead__nav" aria-label={t("shell.home")}>
            <a href="#quote">{t("landing.nav.quote")}</a>
            <a href="#how">{t("landing.nav.how")}</a>
            <a href="#savers">{t("landing.nav.savers")}</a>
            <a href="#agent">{t("landing.nav.agent")}</a>
            <a href="#your-agent">{t("landing.nav.yours")}</a>
            <a href="#proof">{t("landing.nav.proof")}</a>
          </nav>
          <div className="pd-lhead__right">
            <LanguagePicker label={t("shell.language")} value={lang} options={LANGS} onChange={setLang} />
            <Button kind="field" size="md" href="/try" arrow>
              {t("nav.tryIt")}
            </Button>
          </div>
        </div>
      </header>

      {/* 1. Hero: the cheque crossing the fold. */}
      <section className="pd-hero pd-field">
        <div className="pd-hero__text">
          <p className="pd-hero__eyebrow">{t("landing.eyebrow")}</p>
          <h1 className="pd-hero__title">
            <span className="pd-hero__line">
              <span>{t("landing.line1")}</span>
            </span>
            <span className="pd-hero__line">
              <span>
                {line2a}
                <em className="pd-hero__key">
                  {t("landing.key")}
                  <svg className="pd-hero__underline" viewBox="0 0 220 26" preserveAspectRatio="none" aria-hidden="true">
                    <path pathLength="1" d="M6 18 C 60 9, 132 7, 196 12 C 206 13, 212 16, 205 21 C 196 25, 176 20, 186 15" />
                  </svg>
                </em>
                {line2b}
              </span>
            </span>
          </h1>
          <p className="pd-hero__lede">{t("landing.lede")}</p>
          <div className="pd-hero__ctas">
            <Button kind="field" href="#quote" arrow>
              {t("landing.cashCta")}
            </Button>
            <Button kind="fieldline" href="/try">
              {t("landing.storyCta")}
            </Button>
          </div>
        </div>
      </section>
      <div className="pd-hero__stage">
        <div className="pd-hero__cheque">
          <Cheque {...hero} />
        </div>
        <div className="pd-hero__under">
          {open && heroDay !== undefined && (
            <MaturityRail
              day={heroDay}
              term={hero.dueDay}
              value={d.heroQuote?.price}
              label={t("rail.label")}
              todayLabel={t("rail.today", { day: heroDay })}
              worthLabel={t("rail.worth", { amount: "{amount}" })}
              startLabel={t("shell.day", { n: 0 })}
              dueLabel={t("rail.face", { n: hero.dueDay })}
            />
          )}
          <div className="pd-hero__note">
            <p>{reading ? t("landing.reading") : open ? t("landing.liveNote", { id: String(hero.number ?? "") }) : t("landing.specimenNote")}</p>
            <DemoClock label={t("shell.clock", { s: ds })} dayText={heroDay !== undefined ? t("shell.day", { n: heroDay }) : undefined} />
          </div>
        </div>
      </div>

      <main className="pd-landing__main">
        {/* 2. Try the quote: Cash now is the first thing to try. */}
        <section className="pd-lsec" id="quote" data-reveal>
          <p className="pd-eyebrow">{t("landing.quote.eyebrow")}</p>
          <h2 className="pd-lsec__title">{t("landing.quote.title")}</h2>
          <QuoteWidget terms={d.terms} />
        </section>

        {/* 3. How it works: the pinned story. */}
        <section className="pd-lsec" id="how" data-reveal>
          <p className="pd-eyebrow">{t("landing.how.eyebrow")}</p>
          <h2 className="pd-lsec__title">
            {t("landing.how.title1")}
            <br />
            {t("landing.how.title2")}
          </h2>
          <div className="pd-how">
            <div className="pd-how__pin" aria-hidden="true">
              <div className="pd-how__frame">
                <Cheque {...story[step]!.cheque} />
              </div>
            </div>
            <ol className="pd-how__steps">
              {story.map((s, i) => (
                <li
                  key={s.title}
                  className={`pd-how__step${i === step ? " is-current" : ""}`}
                  data-step={i}
                  ref={(el) => {
                    refs.current[i] = el;
                  }}
                >
                  <p className="pd-how__n">{String(i + 1).padStart(2, "0")}</p>
                  <h3 className="pd-how__title">{s.title}</h3>
                  <p className="pd-how__text">{s.text}</p>
                  <div className="pd-how__compact">
                    <Cheque {...s.cheque} />
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* 4. What waiting costs. */}
        <section className="pd-lsec" data-reveal>
          <p className="pd-eyebrow">{t("landing.costs.eyebrow")}</p>
          <h2 className="pd-lsec__title">{t("landing.costs.title")}</h2>
          <p className="pd-lsec__body">{t("landing.costs.body")}</p>
          <CostLedger rows={rows} scaleMaxPct={costs.scaleMaxPct} pct={pct} label={t("landing.costs.label")} />
          <p className="pd-lsec__note">{t("landing.costs.foot")}</p>
        </section>

        {/* 5. For savers. */}
        <section className="pd-lsec" id="savers" data-reveal>
          <div className="pd-savers">
            <div className="pd-savers__text">
              <p className="pd-eyebrow">{t("landing.savers.eyebrow")}</p>
              <h2 className="pd-lsec__title">{t("landing.savers.title")}</h2>
              <p className="pd-lsec__body">{t("landing.savers.text")}</p>
              <Button kind="outline" href="/pool">
                {t("landing.savers.cta")}
              </Button>
            </div>
            <div className="pd-savers__panel">
              <PoolPanel
                title={t("pool.title")}
                rate={rate ? t("pool.rate", { rate }) : undefined}
                reading={d.poolFailed ? "—" : t("pool.reading")}
                stats={[
                  { label: t("pool.cash"), units: d.pool ? BigInt(d.pool.cash) : undefined, help: t("pool.cashHelp") },
                  { label: t("pool.inCheques"), units: inCheques, help: t("pool.inChequesHelp"), locked: !!d.pool && d.pool.held > 0 && ladder.length === d.pool.held },
                  { label: t(net.venueKind === "mock" ? "pool.parkedInMock" : "pool.parked"), units: d.pool ? BigInt(d.pool.venue_value) : undefined, help: net.venueKind === "mock" ? t("pool.parkedMock") : t("pool.parkedHelp") },
                ]}
              >
                {d.poolFailed && <Notice kind="info">{t("pool.failed")}</Notice>}
                <Ladder
                  items={ladder}
                  empty={t("pool.ladderEmpty")}
                  todayLabel={t("pool.today")}
                  dayLabel={(n) => t("shell.day", { n })}
                  itemLabel={(i, amount) => t("pool.ladderItem", { no: i.id.padStart(4, "0"), amount, days: Math.round(i.dueIn) })}
                />
              </PoolPanel>
            </div>
          </div>
          <p className="pd-lsec__note">{linked(t("landing.savers.blend"), t("landing.savers.blendLink"), sources.blendResearch)}</p>
        </section>

        {/* 6. The Guardian agent: its live heartbeat and its latest real drill. */}
        <AgentSection />

        {/* 7. The visitor's own AI agent. */}
        <YourAgentSection />

        {/* 8. Proof: one cheque, receipt by receipt. */}
        <section className="pd-lsec" id="proof" data-reveal>
          <p className="pd-eyebrow">{t("landing.proof.eyebrow")}</p>
          <h2 className="pd-lsec__title">{r ? t("landing.proof.title", { id: r.cheque.id.toString() }) : t("landing.proof.titleSpecimen")}</h2>
          <ol className="pd-receipts">
            {receipts.map((x) => (
              <li key={x.head} className="pd-receipt">
                <p className="pd-receipt__head">
                  {x.head}
                  {!r && ` · ${t("landing.proof.specimen")}`}
                </p>
                <p className="pd-receipt__title">{x.title}</p>
                {x.units !== undefined && (
                  <p className={`pd-receipt__figure${x.lock ? " is-locked" : ""}`}>
                    <Figure units={x.units} size="strip" tab />
                  </p>
                )}
                <p className="pd-receipt__out">{x.out}</p>
              </li>
            ))}
          </ol>
          <p className="pd-lsec__note">
            {!r && <>{t("landing.proof.specimenNote")} </>}
            <a href={`${sources.repo}#proofs`} target="_blank" rel="noreferrer">
              {t("landing.proof.all")}
              {OUT}
            </a>
          </p>
        </section>
      </main>

      {/* 9. Closing: the giant word. */}
      <section className="pd-closing pd-field">
        <div className="pd-closing__inner" data-reveal>
          <p className="pd-closing__text">{t("landing.closing.text")}</p>
          <Button kind="signal" href="/try" arrow>
            {t("landing.closing.cta")}
          </Button>
          <a className="pd-closing__film" href={sources.film} target="_blank" rel="noreferrer">
            {t("shell.film")}
            {OUT}
          </a>
        </div>
        <p className="pd-closing__word" aria-hidden="true">
          {t("landing.closing.word")}
          <span className="pd-closing__dot">.</span>
        </p>
        <footer className="pd-lfoot">
          <div className="pd-lfoot__col">
            <p className="pd-lfoot__strong">Postdated</p>
            <p>{t("landing.footer.tagline")}</p>
            <p>{t("shell.testnet")}</p>
          </div>
          <div className="pd-lfoot__col">
            <p className="pd-lfoot__strong">{t("landing.footer.product")}</p>
            <a href="/try">{t("landing.footer.tryIt")}</a>
            <a href="/write">{t("write.title")}</a>
            <a href="/agent">{t("landing.footer.agent")}</a>
            <a href="/pool">{t("landing.footer.savers")}</a>
            <a href="#proof">{t("landing.footer.proof")}</a>
            <a href={sources.repo} target="_blank" rel="noreferrer">
              {t("shell.github")}
              {OUT}
            </a>
          </div>
          <div className="pd-lfoot__col">
            <p className="pd-lfoot__strong">{t("shell.contracts")}</p>
            {(
              [
                ["shell.names.cheque", net.contracts.cheque],
                ["shell.names.pool", net.contracts.pool],
                ["shell.names.venue", net.contracts.venue],
              ] as [Key, string][]
            ).map(([k, id]) => (
              <p key={id} className="pd-lfoot__contract">
                <span>{t(k)}</span> <Id value={id} kind="contract" copy={false} />
                {k === "shell.names.venue" && net.venueKind === "mock" && <span className="pd-lfoot__note"> {t("shell.mock")}</span>}
              </p>
            ))}
          </div>
          <div className="pd-lfoot__col">
            <p className="pd-lfoot__strong">{t("shell.theme")}</p>
            <p role="radiogroup" aria-label={t("shell.theme")}>
              {themes.map((th, i) => (
                <span key={th}>
                  {i > 0 && <span aria-hidden="true"> · </span>}
                  <button type="button" role="radio" aria-checked={choice === th} className={`pd-lfoot__theme${choice === th ? " is-on" : ""}`} onClick={() => setChoice(th)}>
                    {t(`shell.${th}` as Key)}
                  </button>
                </span>
              ))}
            </p>
            <LanguagePicker label={t("shell.language")} value={lang} options={LANGS} onChange={setLang} />
          </div>
        </footer>
      </section>
    </div>
  );
}
