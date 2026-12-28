// The pool's newest transaction in one plain sentence, with its link. Read from the pool's own chain events.
import { useEffect, useRef, useState } from "react";
import type { PoolActivity } from "@postdated/sdk";
import { useOnScreen } from "../agent/useAgent.ts";
import { useI18n } from "../i18n/index.tsx";
import { pd } from "../lib/net.ts";
import { Id } from "../ui/Id.tsx";
import { formatUsdc } from "../ui/money.ts";
import { useUiText } from "../ui/text.tsx";

const READ_MS = 6_000;

/** `now` is chain time, in Unix seconds. */
export function LastActivity({ now }: { now: number }) {
  const { t } = useI18n();
  const ui = useUiText();
  const box = useRef<HTMLElement>(null);
  const on = useOnScreen(box);
  const [last, setLast] = useState<PoolActivity | null | undefined>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!on) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const read = async () => {
      try {
        const a = await pd.lastPoolActivity();
        if (!live) return;
        setLast((was) => a ?? was ?? null);
        setFailed(false);
      } catch {
        if (live) setFailed(true);
      }
      if (live) timer = setTimeout(read, READ_MS);
    };
    void read();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [on]);

  const say = (a: PoolActivity) =>
    t(a.kind === "return" && !a.byGuardian ? "poolPage.last.returnAnyone" : `poolPage.last.${a.kind}`, {
      amount: formatUsdc(a.amount, ui.group, ui.decimal),
      no: a.cheque?.toString().padStart(4, "0") ?? "",
    });
  const ago = (at: number) => {
    const s = Math.max(0, Math.round(now - at));
    return s < 90 ? t("venue.secondsAgo", { n: s }) : s < 5400 ? t("venue.minutesAgo", { n: Math.round(s / 60) }) : t("venue.hoursAgo", { n: Math.round(s / 3600) });
  };

  return (
    <section className="pd-poolpage__last" ref={box} aria-label={t("poolPage.last.title")}>
      <h2>{t("poolPage.last.title")}</h2>
      <p className="pd-poolpage__lasttext" aria-live="polite">
        {last ? say(last) : t(last === null ? "poolPage.last.empty" : failed ? "poolPage.last.failed" : "poolPage.last.reading")}
      </p>
      {last && (
        <p className="pd-poolpage__lastmeta">
          {ago(last.at)} <Id value={last.tx} kind="tx" copy={false} />
        </p>
      )}
    </section>
  );
}
