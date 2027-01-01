// The tabs one agent has open, for the wallet that owns its money: what each service was given and has collected, and the
// way to end one. What the agent signed for but nobody collected yet isn't on chain, so it can't be shown.
import { useEffect, useRef, useState } from "react";
import { PostdatedError, TAB_NOTICE_S, type Signer, type Tab } from "@postdated/sdk";
import { cleanMemo } from "@postdated/sdk/request";
import { walletError } from "../app/WalletStrip.tsx";
import { useI18n } from "../i18n/index.tsx";
import { useChainNow } from "../lib/hooks.ts";
import { pd } from "../lib/net.ts";
import { walletMoved } from "../lib/wallet.ts";
import { Button } from "../ui/Button.tsx";
import { Id } from "../ui/Id.tsx";
import { Notice } from "../ui/Notice.tsx";
import { lasting, tabState } from "./allow.ts";

type Act = { tab: bigint; at: "ask" | "sending" | "failed"; name?: string };

/** How long a tab has been open, or how long its service still has. */
function Clock({ since, until }: { since?: number; until?: number }) {
  const { locale } = useI18n();
  const { now } = useChainNow();
  return <>{lasting(until === undefined ? now - since! : until - now, locale)}</>;
}

/**
 * `now` is the chain's time; it moves on each time the page looks again, and the tabs are read with it. `opened` says when
 * each tab was opened, once the week's events are read; an older tab isn't in it. `onChange` runs when a tab moves on.
 */
export function TabsCard({ ids, now, signer, opened, onChange }: { ids: readonly bigint[]; now: number; signer: Signer; opened?: ReadonlyMap<bigint, number>; onChange: () => void }) {
  const { t, money, locale } = useI18n();
  const [tabs, setTabs] = useState<Tab[] | undefined>();
  const [failed, setFailed] = useState(false);
  const [act, setAct] = useState<Act | undefined>();
  const [ended, setEnded] = useState<{ tab: bigint; back: bigint; hash: string } | undefined>();
  const key = ids.join();
  useEffect(() => {
    let live = true;
    Promise.all(key ? key.split(",").map((id) => pd.getTab(BigInt(id))) : []).then(
      (all) => {
        if (!live) return;
        setTabs(all);
        setFailed(false);
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [key, now]);

  const state = tabs?.map((x) => `${x.id}:${x.taken}:${x.leaves}:${x.closed}`).join();
  const before = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (state === undefined) return;
    if (before.current !== undefined && before.current !== state) onChange();
    before.current = state;
  }, [state, onChange]);

  const run = async (tab: bigint, send: () => Promise<void>) => {
    setAct({ tab, at: "sending" });
    try {
      await send();
      setAct(undefined);
    } catch (e) {
      setAct({ tab, at: "failed", name: e instanceof PostdatedError ? e.errorName : undefined });
    }
    walletMoved();
  };
  const leave = (x: Tab) =>
    run(x.id, async () => {
      const r = await pd.leaveTab(signer, x.id);
      // Shown at once, even while the node that is read still trails.
      setTabs((all) => all?.map((o) => (o.id === x.id ? { ...o, leaves: BigInt(r.value) } : o)));
    });
  const bringBack = (x: Tab) =>
    run(x.id, async () => {
      const r = await pd.endTab(signer, x.id);
      setEnded({ tab: x.id, back: r.value, hash: r.hash });
    });

  const shown = tabs?.filter((x) => x.id !== ended?.tab && ids.includes(x.id));
  return (
    <>
      {ended && (
        <Notice kind="info" title={t("allow.tabs.done", { id: String(ended.tab), amount: money(ended.back) })}>
          <span className="pd-write__tx">
            <Id value={ended.hash} kind="tx" copy={false} />
          </span>
        </Notice>
      )}
      {ids.length > 0 && !tabs && <Notice kind="pending">{t(failed ? "allow.unread" : "strip.reading")}</Notice>}
      {!!shown?.length && (
        <section className="pd-allow__card pd-allow__tabs" aria-labelledby="pd-allow-tabs">
          <h2 className="pd-write__dtitle" id="pd-allow-tabs">
            {t("allow.tabs.title")}
          </h2>
          <p className="pd-allow__sub">{t("allow.tabs.text")}</p>
          <ul>
            {shown.map((x) => {
              const state = tabState(x, now);
              const mine = act?.tab === x.id ? act : undefined;
              const rest = BigInt(x.amount) - BigInt(x.taken);
              const memo = cleanMemo(x.memo).trim();
              const time = new Date(Number(x.leaves) * 1000).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
              return (
                <li key={String(x.id)}>
                  <p className="pd-allow__who">
                    <span className="pd-allow__name">{t("allow.tabs.name", { id: String(x.id) })}</span>
                    <Id value={x.to} kind="account" copy={false} />
                  </p>
                  {memo && <p className="pd-allow__memo">{memo}</p>}
                  <dl className="pd-allow__facts">
                    <div>
                      <dt>{t("allow.tabs.held")}</dt>
                      <dd>{money(BigInt(x.amount))}</dd>
                    </div>
                    <div>
                      <dt>{t("allow.tabs.taken")}</dt>
                      <dd>{money(BigInt(x.taken))}</dd>
                    </div>
                    {state === "open" && opened && (
                      <div>
                        <dt>{t("allow.tabs.openFor")}</dt>
                        <dd>{opened.has(BigInt(x.id)) ? <Clock since={opened.get(BigInt(x.id))!} /> : t("allow.tabs.overWeek")}</dd>
                      </div>
                    )}
                    {state === "closing" && (
                      <div>
                        <dt>{t("allow.tabs.timeLeft")}</dt>
                        <dd>
                          <Clock until={Number(x.leaves)} />
                        </dd>
                      </div>
                    )}
                  </dl>
                  <p className="pd-allow__sub">{state === "open" ? t("allow.tabs.noEnd") : t(`allow.tabs.${state}`, { time })}</p>
                  {mine?.at === "ask" && <p>{t("allow.tabs.endAsk", { s: TAB_NOTICE_S })}</p>}
                  {mine?.at === "failed" && (
                    <Notice kind="failed" title={t("notice.failed")}>
                      {walletError(t, mine.name) ?? t("allow.tabs.failed")}
                    </Notice>
                  )}
                  {state !== "closing" && (
                    <div className="pd-write__actions">
                      {state !== "open" ? (
                        <Button size="md" busy={mine?.at === "sending"} busyLabel={t("allow.approve")} disabled={act?.at === "sending"} onClick={() => void bringBack(x)}>
                          {rest > 0n ? t("allow.tabs.back", { amount: money(rest) }) : t("allow.tabs.clear")}
                        </Button>
                      ) : (
                        <>
                          <Button kind={mine?.at === "ask" ? "primary" : "outline"} size="md" busy={mine?.at === "sending"} busyLabel={t("allow.approve")} disabled={act?.at === "sending"} onClick={() => (mine?.at === "ask" ? void leave(x) : setAct({ tab: x.id, at: "ask" }))}>
                            {t("allow.tabs.end")}
                          </Button>
                          {mine?.at === "ask" && (
                            <Button kind="outline" size="md" onClick={() => setAct(undefined)}>
                              {t("allow.keep")}
                            </Button>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}
