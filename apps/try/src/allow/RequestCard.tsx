// The cheques and tabs an agent can't write alone, for its owner to read and answer. The wallet signs for this one request and
// its total, so whatever the agent sends next can't be approved in its place.
import { useState } from "react";
import { PostdatedError, isWaiting, type ApprovalRequest, type Signer } from "@postdated/sdk";
import { cleanMemo } from "@postdated/sdk/request";
import { walletError } from "../app/WalletStrip.tsx";
import { useI18n } from "../i18n/index.tsx";
import { net, pd } from "../lib/net.ts";
import { walletMoved } from "../lib/wallet.ts";
import { Button } from "../ui/Button.tsx";
import { Figure } from "../ui/Figure.tsx";
import { Id, explorerUrl, shortId } from "../ui/Id.tsx";
import { Notice } from "../ui/Notice.tsx";
import type { Mine } from "./AgentView.tsx";
import { DAY, overOne } from "./allow.ts";

type Phase = { at: "ask" | "approving" | "declining" } | { at: "failed"; name?: string };
type Done = { request: bigint; hash: string; written?: { n: bigint; tab: boolean }[] };
const LIMITS = ["OverChequeLimit", "OverDayLimit", "TooManyCheques", "NotEnoughLeft", "TooManyTabs"];

export function RequestCard({ a, latest, now, signer }: { a: Mine; latest?: ApprovalRequest; now: number; signer: Signer }) {
  const { t, money, locale } = useI18n();
  const [shown, setShown] = useState<ApprovalRequest | undefined>();
  const [phase, setPhase] = useState<Phase>({ at: "ask" });
  const [done, setDone] = useState<Done | undefined>();

  const open = isWaiting(latest, now) && latest.id !== done?.request ? latest : undefined;
  // A newer list never slides under the buttons while the owner reads this one.
  if (!shown && open) setShown(open);
  const r = shown;
  const replaced = !!r && !!open && open.id !== r.id;
  const gone = !!r && !open;
  const busy = phase.at === "approving" || phase.at === "declining";
  if (gone && !busy && phase.at !== "failed") setShown(undefined);

  const answer = async (yes: boolean) => {
    if (!r) return;
    setPhase({ at: yes ? "approving" : "declining" });
    try {
      if (yes) {
        const sent = await pd.approveRequest(signer, a.id, r);
        setDone({ request: r.id, hash: sent.hash, written: sent.value.map((n, i) => ({ n, tab: !!r.payments[i]?.tab })) });
      } else setDone({ request: r.id, hash: (await pd.declineRequest(signer, a.id, r.id)).hash });
      setShown(undefined);
      setPhase({ at: "ask" });
    } catch (e) {
      setPhase({ at: "failed", name: e instanceof PostdatedError ? e.errorName : undefined });
    }
    walletMoved();
  };
  const next = () => {
    setShown(open);
    setPhase({ at: "ask" });
  };

  const why = (name?: string) =>
    walletError(t, name) ?? t(name === "NoRequest" || name === "RequestExpired" ? "allow.request.over" : name && LIMITS.includes(name) ? "allow.request.limits" : "allow.request.failed");
  const by = r && new Date((Number(r.at) + 7 * DAY) * 1000).toLocaleDateString(locale, { day: "numeric", month: "short" });

  return (
    <>
      {done && !r && (
        <Notice kind="info" title={t(!done.written ? "allow.request.declined" : done.written.every((w) => w.tab) ? "allow.request.approvedTab" : "allow.request.approved")}>
          {done.written ? (
            <span className="pd-allow__links">
              {done.written.map(({ n, tab }) =>
                tab ? (
                  <span key={`tab-${n}`}>{t("allow.tabs.name", { id: String(n) })}</span>
                ) : (
                  <a key={String(n)} href={`/cheques/${n}`}>
                    {t("team.open", { id: String(n) })}
                  </a>
                ),
              )}
            </span>
          ) : (
            t("allow.request.nothing")
          )}
          <span className="pd-write__tx">
            <Id value={done.hash} kind="tx" copy={false} />
          </span>
        </Notice>
      )}
      {r && (
        <section className="pd-allow__card pd-allow__request" aria-labelledby="pd-allow-request">
          <h2 className="pd-write__dtitle" id="pd-allow-request">
            {t("allow.request.title")}
          </h2>
          <p className="pd-allow__left">{t("allow.request.total", { amount: money(BigInt(r.total)) })}</p>
          <p className="pd-allow__ask">{t(`allow.request.${r.payments.length === 1 ? (r.payments[0]!.tab ? "oneTab" : "one") : r.payments.some((p) => p.tab) ? "mixed" : "many"}`, { n: r.payments.length })}</p>
          <ol className="pd-allow__pays">
            {r.payments.map((p, i) => {
              const memo = cleanMemo(p.memo).trim();
              return (
                <li key={i}>
                  <span className="pd-allow__what">
                    <a className="pd-allow__to" href={explorerUrl("account", p.to)} target="_blank" rel="noreferrer">
                      {p.to}
                    </a>
                    {memo && <span className="pd-allow__memo">{memo}</span>}
                    <span className="pd-allow__sub">{p.tab ? t("allow.request.tab") : t("allow.request.due", { n: Math.round(Number(p.term) / net.daySeconds), s: net.daySeconds })}</span>
                  </span>
                  <span className="pd-allow__sum">
                    <Figure units={BigInt(p.amount)} size="body" tab unit={false} />
                  </span>
                </li>
              );
            })}
          </ol>
          {overOne(r.payments, BigInt(a.per_cheque)).map(([to, sum]) => (
            <Notice key={to} kind="info" title={t("allow.request.careful")}>
              {t("allow.request.split", { name: shortId(to), sum: money(sum), each: money(BigInt(a.per_cheque)) })}
            </Notice>
          ))}
          {r.payments.some((p) => p.to === a.agent) && (
            <Notice kind="info" title={t("allow.request.careful")}>
              {t("allow.request.self")}
            </Notice>
          )}
          {phase.at === "failed" && (
            <Notice kind="failed" title={t("notice.failed")}>
              {why(phase.name)}
            </Notice>
          )}
          {replaced && !busy ? (
            <Notice
              kind="pending"
              title={t("allow.request.newer")}
              action={
                <Button size="md" onClick={next}>
                  {t("allow.request.show")}
                </Button>
              }
            >
              {t("allow.request.newerText")}
            </Notice>
          ) : (
            <>
              {!(gone && !busy) && (
                <div className="pd-write__actions">
                  <Button size="md" busy={phase.at === "approving"} busyLabel={t("allow.approve")} disabled={busy} onClick={() => void answer(true)}>
                    {t("allow.request.yes")}
                  </Button>
                  <Button kind="outline" size="md" busy={phase.at === "declining"} busyLabel={t("allow.approve")} disabled={busy} onClick={() => void answer(false)}>
                    {t("allow.request.no")}
                  </Button>
                </div>
              )}
              <p className="pd-allow__sub">{t("allow.request.until", { date: by! })}</p>
            </>
          )}
        </section>
      )}
    </>
  );
}
