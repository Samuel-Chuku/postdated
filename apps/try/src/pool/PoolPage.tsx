// /pool: the Cash now pool for savers. Its figures, the cheques it holds by due date, and where its spare cash sits.
import { useEffect, useState } from "react";
import { venueState, type RecentCheque } from "@postdated/sdk";
import sources from "../content/sources.json";
import { LANGS, useI18n, type Key } from "../i18n/index.tsx";
import { net, pd } from "../lib/net.ts";
import { useVenue } from "../lib/useVenue.ts";
import { DemoClock } from "../ui/DemoClock.tsx";
import { Ladder } from "../ui/Ladder.tsx";
import { formatUsdc } from "../ui/money.ts";
import { Notice } from "../ui/Notice.tsx";
import { PoolPanel } from "../ui/PoolPanel.tsx";
import { Footer, Header, LanguagePicker } from "../ui/Shell.tsx";
import { useUiText } from "../ui/text.tsx";
import { VenuePanel } from "../ui/VenuePanel.tsx";
import "../landing/landing.css";
import "./pool.css";

export function PoolPage() {
  const { t, lang, setLang } = useI18n();
  const ui = useUiText();
  const fig = (u: bigint) => formatUsdc(u, ui.group, ui.decimal);
  useEffect(() => {
    document.title = `${t("poolPage.title")} · Postdated`;
  }, [t]);

  const { venue, failed } = useVenue(true, 10_000);
  const [terms, setTerms] = useState<{ rateBps: number; feeBps: number } | undefined>();
  const [held, setHeld] = useState<RecentCheque[] | undefined>();
  useEffect(() => {
    pd.poolTerms().then(setTerms).catch(() => undefined);
    pd.cheques
      .recent({ state: "held", limit: 20 })
      .then(setHeld)
      .catch(() => setHeld([]));
  }, []);

  const now = Date.now() / 1000;
  const ds = net.daySeconds;
  const ladder = (held ?? []).map((r) => ({ id: r.cheque.id.toString(), dueIn: Math.max(0, (Number(r.cheque.due) - now) / ds), amount: BigInt(r.cheque.amount) }));
  // The rate always shows two decimals (7.00%), as on the try page; the fee is a share, so 10%.
  const pct = (bps: number, places: number) => `${new Intl.NumberFormat(lang, { maximumFractionDigits: places, minimumFractionDigits: places }).format(bps / 100)}%`;
  const state = venue ? venueState(venue.status) : undefined;
  const ago = (at: number) => {
    const secs = Math.max(0, Math.round(now - at));
    return secs < 90 ? t("venue.secondsAgo", { n: secs }) : secs < 5400 ? t("venue.minutesAgo", { n: Math.round(secs / 60) }) : t("venue.hoursAgo", { n: Math.round(secs / 3600) });
  };
  const [noteBefore, noteAfter] = t("poolPage.venueNote").split(t("poolPage.venueLink"));
  const venueDep = (net.venueKind === "mock" ? t("shell.mock") : undefined) as string | undefined;

  return (
    <div className="landing">
      <Header
        home={t("shell.home")}
        clock={<DemoClock label={t("shell.clock", { s: net.daySeconds })} />}
        language={<LanguagePicker label={t("shell.language")} value={lang} options={LANGS} onChange={setLang} />}
        action={
          <a className="pd-btn pd-btn--primary pd-btn--small" href="/try">
            {t("nav.tryIt")}
          </a>
        }
      />
      <main className="landing__main pool">
        <header className="pool__head">
          <h1 className="pool__title">{t("poolPage.title")}</h1>
          <p className="pool__lede">{terms ? t("poolPage.lede", { rate: pct(terms.rateBps, 2), fee: pct(terms.feeBps, 0) }) : " "}</p>
        </header>

        <PoolPanel
          title={t("poolPage.holds")}
          reading={failed && !venue ? "—" : t("pool.reading")}
          stats={[
            { label: t("pool.cash"), units: venue?.cash, help: t("pool.cashHelp") },
            {
              label: t("pool.inCheques"),
              units: venue ? venue.value - venue.cash - venue.parked : undefined,
              help: t("pool.inChequesHelp"),
              locked: !!venue && venue.held > 0 && held !== undefined && ladder.length === venue.held,
            },
          ]}
        >
          {failed && !venue && <Notice kind="info">{t("pool.failed")}</Notice>}
          <p className="pool__ladder-title">{t("poolPage.ladder")}</p>
          <Ladder
            items={ladder}
            height={240}
            empty={t("pool.ladderEmpty")}
            todayLabel={t("pool.today")}
            dayLabel={(n) => t("shell.day", { n })}
            itemLabel={(i, amount) => t("pool.ladderItem", { no: i.id.padStart(4, "0"), amount, days: Math.round(i.dueIn) })}
          />
        </PoolPanel>

        <div className="pool__venue">
          <VenuePanel
            title={t("venue.title")}
            intro={t("venue.intro")}
            name={net.venueKind === "mock" ? t("venue.mock") : t("venue.blend")}
            id={net.contracts.venue}
            state={state}
            statusWord={state ? t(`venue.${state}` as Key) : undefined}
            parkedLabel={t("venue.parked")}
            parked={venue?.parked}
            logTitle={t("venue.log")}
            log={venue?.moves.map((m) => ({
              key: m.tx,
              text: `${ago(m.at)} · ${t(m.kind === "park" ? "venue.park" : m.byGuardian ? "venue.unpark" : "venue.unparkAnyone", { amount: fig(m.amount) })}`,
              tx: m.tx,
            }))}
            empty={t("venue.empty")}
            reading={failed && !venue ? t("venue.failed") : t("venue.reading")}
          />
          <p className="pool__note">
            {noteBefore}
            <a href="/try">{t("poolPage.venueLink")}</a>
            {noteAfter}
          </p>
        </div>
      </main>
      <Footer
        github={sources.repo}
        contracts={[
          { name: t("shell.names.cheque"), id: net.contracts.cheque },
          { name: t("shell.names.pool"), id: net.contracts.pool },
          { name: t("shell.names.tap"), id: net.contracts.tap },
          { name: t("shell.names.venue"), id: net.contracts.venue, note: venueDep },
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
