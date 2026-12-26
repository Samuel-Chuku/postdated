// /: the landing page. Its job is to show the product working, so it is built from the same components
// the try page uses, holding real testnet data, with specimens only when there is none to read.
import { useEffect, type ReactNode } from "react";
import type { RecentCheque } from "@postdated/sdk";
import { Button } from "../ui/Button.tsx";
import { Cheque, type ChequeProps } from "../ui/Cheque.tsx";
import { CostLedger, type CostRow } from "../ui/CostLedger.tsx";
import { DemoClock } from "../ui/DemoClock.tsx";
import { shortId } from "../ui/Id.tsx";
import { Ladder } from "../ui/Ladder.tsx";
import { MaturityRail } from "../ui/MaturityRail.tsx";
import { MoneyPath } from "../ui/MoneyPath.tsx";
import { Notice } from "../ui/Notice.tsx";
import { PoolPanel } from "../ui/PoolPanel.tsx";
import { ProofsTable, type Claim } from "../ui/ProofsTable.tsx";
import { Footer, Header, LanguagePicker } from "../ui/Shell.tsx";
import { LANGS, useI18n } from "../i18n/index.tsx";
import { useChainNow } from "../lib/hooks.ts";
import { deployments, net } from "../lib/net.ts";
import costs from "../content/costs.json";
import sources from "../content/sources.json";
import claims from "../generated/claims.json";
import { useLanding } from "./useLanding.ts";

const USDC = 10_000_000n;
/** The spec's test vector: 2,000 due in 30 days at 7% pays 1,988.5589757. Specimens only. */
const SPECIMEN_FACE = 2000n * USDC;
const SPECIMEN_PRICE = 19_885_589_757n;
const SPECIMEN_DAYS = 30;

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

export function Landing() {
  const { t, lang, setLang } = useI18n();
  const { now } = useChainNow();
  const d = useLanding();
  useEffect(() => {
    document.title = t("landing.meta");
  }, [t]);
  const clock = t("shell.clock", { s: net.daySeconds });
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
  const how: { title: string; text: string; cheque: ChequeProps; live: boolean }[] = [
    { title: t("landing.how1Title"), text: t("landing.how1Text"), cheque: open ? real(open, "locked") : specimen("locked"), live: !!open },
    { title: t("landing.how2Title"), text: t("landing.how2Text"), cheque: held ? real(held, "held") : specimen("held"), live: !!held },
    { title: t("landing.how3Title"), text: t("landing.how3Text"), cheque: paid ? real(paid, "paid") : specimen("paid"), live: !!paid },
  ];

  const rows: CostRow[] = costs.rows.map((r) => {
    const tr = (r as { i18n?: Record<string, { name: string; cost: string }> }).i18n?.[lang];
    return { ...r, name: tr?.name ?? r.name, cost: tr?.cost ?? r.cost };
  });
  const pct = (n: number) => `${new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(n)}%`;

  // The ladder lists the pool's cheques this read found; the In cheques figure is green only when
  // every one it counts is on the ladder with its link.
  const ladder = (d.recent ?? [])
    .filter((r) => r.cheque.status === 0 && r.cheque.holder === net.contracts.pool)
    .map((r) => ({ id: r.cheque.id.toString(), dueIn: Math.max(0, (Number(r.cheque.due) - now) / ds), amount: BigInt(r.cheque.amount) }));
  const rate = d.rateBps !== undefined ? pct(d.rateBps / 100) : undefined;
  const inCheques = d.pool ? BigInt(d.pool.cost) + BigInt(d.pool.accrued) : undefined;
  const venue = (deployments.contracts as Record<string, { kind?: string }>).venue;

  const proven = (claims as Claim[]).filter((c) => c.evidence.test || c.evidence.tx).slice(0, 8);

  return (
    <div className="landing">
      <Header
        home={t("shell.home")}
        clock={<DemoClock label={clock} dayText={heroDay !== undefined ? t("shell.day", { n: heroDay }) : undefined} />}
        language={<LanguagePicker label={t("shell.language")} value={lang} options={LANGS} onChange={setLang} />}
        action={
          <a className="pd-btn pd-btn--primary pd-btn--small" href="/try">
            {t("nav.tryIt")}
          </a>
        }
      />

      <main className="landing__main">
        {/* 1. Hero */}
        <section className="landing__hero">
          <div className="landing__hero-text">
            <p className="landing__eyebrow">{t("landing.eyebrow")}</p>
            <h1 className="landing__h1">{t("landing.title")}</h1>
            <p className="landing__lede">{t("landing.lede")}</p>
            <div className="landing__ctas">
              <a className="pd-btn pd-btn--primary" href="/try">
                {t("landing.tryCta")}
              </a>
              <Button kind="secondary" href={sources.repo}>
                {t("landing.contracts")}
              </Button>
            </div>
            <p className="landing__small">{t("landing.takes")}</p>
          </div>
          <div className="landing__hero-cheque">
            {reading ? (
              <p className="landing__reading">{t("landing.reading")}</p>
            ) : (
              <>
                <Cheque {...hero} />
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
                <p className="landing__small">{open ? t("landing.liveNote") : t("landing.specimenNote")}</p>
              </>
            )}
            <div className="landing__phone-clock">
              <DemoClock label={clock} dayText={heroDay !== undefined ? t("shell.day", { n: heroDay }) : undefined} />
            </div>
          </div>
        </section>

        {/* 2. The problem */}
        <section className="landing__section landing__narrow">
          <h2 className="landing__h2">{t("landing.problemTitle")}</h2>
          <p className="landing__body">{t("landing.problem1")}</p>
          <p className="landing__body">{t("landing.problem2")}</p>
        </section>

        {/* 3. How it works */}
        <section className="landing__section">
          <h2 className="landing__h2">{t("landing.howTitle")}</h2>
          <ol className="landing__how">
            {how.map((h, i) => (
              <li key={i} className="landing__how-step">
                <span className="landing__how-n">{i + 1}</span>
                <h3 className="landing__h3">{h.title}</h3>
                <p className="landing__text">{h.text}</p>
                {reading ? <p className="landing__reading">{t("landing.reading")}</p> : <Cheque {...h.cheque} />}
              </li>
            ))}
          </ol>
          <MoneyPath
            t={{
              title: t("landing.path.title"),
              payer: [t("landing.path.payer"), t("landing.path.payerSub")],
              cheque: [t("landing.path.cheque"), shortId(net.contracts.cheque)],
              holder: [t("landing.path.holder"), t("landing.path.holderSub")],
              savers: [t("landing.path.savers"), t("landing.path.saversSub")],
              pool: [t("landing.path.pool"), shortId(net.contracts.pool)],
              blend: [t("landing.path.blend"), venue?.kind === "mock" ? `${shortId((deployments.contracts as Record<string, { id: string }>).venue!.id)} ${t("shell.mock")}` : ""],
              locks: t("landing.path.locks"),
              paysOnDate: t("landing.path.paysOnDate"),
              paysNow: t("landing.path.paysNow"),
              deposit: t("landing.path.deposit"),
              idle: t("landing.path.idle"),
              noAdmin: t("landing.path.noAdmin"),
            }}
          />
          <p className="landing__text landing__narrow">{linked(t("landing.greensill"), t("landing.greensillLink"), sources.greensill)}</p>
        </section>

        {/* 4. What waiting costs */}
        <section className="landing__section">
          <h2 className="landing__h2">{t("landing.costsTitle")}</h2>
          <CostLedger rows={rows} scaleMaxPct={costs.scaleMaxPct} pct={pct} label={t("landing.costsLabel")} />
          <p className="landing__note">{t("landing.costsFoot")}</p>
        </section>

        {/* 5. For savers */}
        <section className="landing__section">
          <div className="landing__savers">
            <div className="landing__savers-text">
              <h2 className="landing__h2">{t("landing.saversTitle")}</h2>
              <p className="landing__text">{t("landing.saversText")}</p>
              <a className="pd-btn pd-btn--secondary" href="/pool">
                {t("landing.seePool")}
              </a>
            </div>
            <PoolPanel
              title={t("pool.title")}
              rate={rate ? t("pool.rate", { rate }) : undefined}
              reading={d.poolFailed ? "—" : t("pool.reading")}
              stats={[
                { label: t("pool.cash"), units: d.pool ? BigInt(d.pool.cash) : undefined, help: t("pool.cashHelp") },
                { label: t("pool.inCheques"), units: inCheques, help: t("pool.inChequesHelp"), locked: !!d.pool && d.pool.held > 0 && ladder.length === d.pool.held },
                { label: t("pool.parked"), units: d.pool ? BigInt(d.pool.venue_value) : undefined, help: venue?.kind === "mock" ? t("pool.parkedMock") : t("pool.parkedHelp") },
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
          <p className="landing__note landing__narrow">{linked(t("landing.blend"), t("landing.blendLink"), sources.blendResearch)}</p>
        </section>

        {/* 6. What it refuses */}
        <section className="landing__section">
          <h2 className="landing__h2">{t("landing.refusesTitle")}</h2>
          <div className="landing__refusals">
            {[
              { title: t("landing.refuse1Title"), body: t("landing.refuse1Body"), test: "payer_cannot_cancel_a_cheque", href: sources.cancelTest, code: "error 5 · NotHolder" },
              { title: t("landing.refuse2Title"), body: t("landing.refuse2Body"), test: "parking_in_a_venue_that_is_on_ice_is_refused", href: sources.onIceTest, code: "VenueNotActive" },
            ].map((r) => (
              <div key={r.test} className="landing__refusal">
                <h3 className="landing__h3">{r.title}</h3>
                <Notice
                  kind="refused"
                  title={t("notice.refused")}
                  foot={
                    <>
                      {r.code} ·{" "}
                      <a href={r.href} target="_blank" rel="noreferrer">
                        test {r.test} <span className="pd-out" aria-hidden="true">{"↗\uFE0E"}</span>
                      </a>
                    </>
                  }
                >
                  {r.body}
                </Notice>
              </div>
            ))}
          </div>
          <p className="landing__note">{t("landing.refusesFoot")}</p>
        </section>

        {/* 7. Proof */}
        <section className="landing__section">
          <h2 className="landing__h2">{t("landing.proofTitle")}</h2>
          <ProofsTable
            claims={proven}
            labels={{
              claim: t("proofs.claim"),
              network: t("proofs.network"),
              evidence: t("proofs.evidence"),
              command: t("proofs.command"),
              pending: t("proofs.pending"),
              testnet: t("proofs.testnet"),
              tests: t("proofs.tests"),
            }}
          />
        </section>

        {/* 8. Closing */}
        <section className="landing__section landing__closing">
          <h2 className="landing__h2">{t("landing.closingTitle")}</h2>
          <a className="pd-btn pd-btn--primary" href="/try">
            {t("landing.tryCta")}
          </a>
        </section>
      </main>

      <Footer
        github={sources.repo}
        contracts={[
          { name: t("shell.names.cheque"), id: net.contracts.cheque },
          { name: t("shell.names.pool"), id: net.contracts.pool },
          { name: t("shell.names.tap"), id: net.contracts.tap },
          ...(venue ? [{ name: t("shell.names.venue"), id: (deployments.contracts as Record<string, { id: string }>).venue!.id, note: venue.kind === "mock" ? t("shell.mock") : undefined }] : []),
        ]}
        labels={{
          testnet: t("shell.testnet"),
          github: t("shell.github"),
          contracts: t("shell.contracts"),
          theme: t("shell.theme"),
          system: t("shell.system"),
          light: t("shell.light"),
          dark: t("shell.dark"),
        }}
      />
    </div>
  );
}
