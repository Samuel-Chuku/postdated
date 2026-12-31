// The cheques of a list payment, once written: each row shows how far it is and opens in place, with its own controls.
// The story's cheque is marked, because its buttons are in the step above.
import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import type { Quote } from "@postdated/sdk";
import { Button } from "../ui/Button.tsx";
import { Id } from "../ui/Id.tsx";
import { Notice } from "../ui/Notice.tsx";
import { formatUsdc } from "../ui/money.ts";
import { useUiText } from "../ui/text.tsx";
import { useI18n, type Key } from "../i18n/index.tsx";
import { net, pd } from "../lib/net.ts";
import type { Attempt } from "../lib/session.ts";
import { attemptsOn, type BoardCheque } from "./board.ts";
import { attemptText, REPO } from "./story.ts";
import type { TryState } from "./useTry.ts";

const TESTS = `${REPO}/blob/main/tests/acceptance/tests`;
/** The contract test that holds each refusal. */
export const refusalTest = (name?: string, pool?: boolean) =>
  pool
    ? { name: "only_the_holder_can_cash_a_cheque", href: `${TESTS}/pool.rs#L35` }
    : name === "NotDue"
      ? { name: "settle_before_due_is_refused", href: `${TESTS}/cheque.rs#L100` }
      : name === "NotOpen"
        ? { name: "settle_pays_the_current_holder_exactly_once", href: `${TESTS}/cheque.rs#L108` }
        : name === "PastDue"
          ? { name: "transfer_and_release_after_due_are_refused", href: `${TESTS}/cheque.rs#L135` }
          : { name: "payer_cannot_cancel_a_cheque", href: `${TESTS}/cheque.rs#L68` };

/** The line under a refusal: the contract's error, and the test that holds it. */
export function RefusalFoot({ code, name, pool, tx }: { code?: number; name?: string; pool?: boolean; tx?: string }) {
  const test = refusalTest(name, pool);
  return (
    <>
      error {code ?? 5} · {name ?? "NotHolder"} ·{" "}
      {tx && (
        <>
          tx <Id value={tx} kind="tx" copy={false} /> ·{" "}
        </>
      )}
      <a href={test.href} target="_blank" rel="noreferrer">
        test {test.name}
        <span className="pd-out" aria-hidden="true">{" ↗\uFE0E"}</span>
      </a>
    </>
  );
}

export function ChequeBoard({ s }: { s: TryState }) {
  const { t } = useI18n();
  const ui = useUiText();
  const title = t("steps.write.many.written", { n: s.board.length });
  // The first cheque with controls of its own starts open, so a visitor sees there are some.
  const [open, setOpen] = useState<string | undefined>(() => s.board.find((c) => !c.story)?.id);
  return (
    <section className="pd-list pd-try__team" aria-label={title}>
      <header className="pd-try__teamhead">
        <h3 className="pd-list__title">{title}</h3>
        <p className="pd-try__small">{t("steps.write.many.after")}</p>
      </header>
      <ol className="pd-list__rows">
        {s.board.map((c) => {
          const on = open === c.id;
          const live = c.state === "open" || c.state === "due";
          return (
            <li key={c.id} className={`pd-board__item${on ? " is-open" : ""}`}>
              <button type="button" className="pd-list__row pd-try__teamrow pd-board__row" aria-expanded={on} aria-controls={`pd-board-${c.id}`} onClick={() => setOpen(on ? undefined : c.id)}>
                <span className="pd-list__no">{c.id}</span>
                <span className="pd-list__who">
                  <span className="pd-list__name">
                    {t(`names.${c.to}`)}
                    {c.story && <span className="pd-board__mark">{t("board.story")}</span>}
                  </span>
                  <span className="pd-list__sub">{c.memo}</span>
                </span>
                <span className="pd-board__state">
                  {c.state === "paid" || c.state === "returned" ? (
                    <span className={`pd-list__chip pd-list__chip--${c.state}`}>{t(`board.${c.state}`)}</span>
                  ) : (
                    <>
                      {c.sold && <span className="pd-list__chip pd-list__chip--held">{t("board.sold")}</span>}
                      <span className="pd-try__teamdue">{c.state === "due" ? t("board.due") : t("board.day", { day: c.day, due: c.days })}</span>
                    </>
                  )}
                </span>
                <span className="pd-list__amount pd-tab">{formatUsdc(c.amount, ui.group, ui.decimal)}</span>
                <ChevronDown className="pd-board__chevron" size={18} strokeWidth={1.75} aria-hidden="true" />
                <span className={`pd-board__track${live ? "" : " is-over"}`} aria-hidden="true">
                  <span style={{ width: `${live ? (c.day / c.days) * 100 : 100}%` }} />
                </span>
              </button>
              {on && (
                <div className="pd-board__panel" id={`pd-board-${c.id}`}>
                  <Controls c={c} s={s} />
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Controls({ c, s }: { c: BoardCheque; s: TryState }) {
  const { t } = useI18n();
  const ui = useUiText();
  const fig = (u: bigint) => formatUsdc(u, ui.group, ui.decimal);
  const mine = s.side?.id === c.id ? s.side : undefined;
  const doing = (what: string) => mine?.what === what && mine.state === "running";
  const wait = s.storyBusy || (s.side?.state === "running" && !mine);

  // The pool buys until a day before the date.
  const canCash = !c.story && c.state === "open" && !c.sold;
  const inTime = canCash && c.due - s.now >= net.daySeconds;
  const [quote, setQuote] = useState<Quote | undefined>();
  useEffect(() => {
    if (!inTime) return;
    let live = true;
    const read = () => pd.quote(BigInt(c.id)).then((q) => live && setQuote(q)).catch(() => undefined);
    void read();
    const timer = setInterval(read, net.daySeconds * 1000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [inTime, c.id]);

  const name = t(`names.${c.to}`);
  const paidTo = s.session.team?.find((x) => x.id === c.id)?.closed?.holder ?? s.session.settled?.holder;
  const v = { name, face: fig(c.amount), due: c.days };
  const text =
    c.state === "returned"
      ? t("board.returnedText", v)
      : c.state === "paid"
        ? t("board.paidText", { ...v, who: paidTo === "pool" ? t("names.poolThe") : paidTo === "saver" ? t("names.saverThe") : t("names.receiver") })
        : c.story
          ? t("board.storyText")
          : c.state === "due"
            ? t("board.dueText")
            : c.sold
              ? t("board.soldText", { ...v, amount: c.soldFor !== undefined ? fig(c.soldFor) : "…" })
              : !inTime
                ? t("board.closeText", v)
                : quote
                  ? t("board.now", { ...v, price: fig(quote.price) })
                  : t("board.reading");

  const tries = attemptsOn(c);
  // The newest answer that still belongs to this cheque.
  const last = (s.session.attempts ?? []).filter((a: Attempt) => a.id === c.id).at(-1);
  const act = c.state === "due" && !c.story ? "settle" : inTime ? "cash" : undefined;
  return (
    <>
      <p className="pd-board__text">
        {text} {c.payTx && <Id value={c.payTx} kind="tx" copy={false} />}
      </p>
      {act && (
        <div className="pd-board__actions">
          <Button size="md" busy={doing(act)} busyLabel={t(act === "cash" ? "steps.cash.busy" : "steps.settle.busy")} disabled={wait} reason={t("board.wait")} onClick={() => (act === "cash" ? s.actions.cashSide(c) : s.actions.settleSide(c))}>
            {t(act === "cash" ? "steps.cash.cta" : "steps.settle.cta")}
          </Button>
        </div>
      )}
      {tries.length > 0 && (
        <div className="pd-board__tries" role="group" aria-label={t("board.break")}>
          <span className="pd-board__label">{t("board.break")}</span>
          <div className="pd-board__actions">
            {tries.map((k) => (
              <Button key={k} kind="outline" size="md" busy={doing(k)} busyLabel={t("board.asking")} disabled={s.side?.state === "running" && !doing(k)} onClick={() => s.actions.attempt(c, k)}>
                {t(`board.try.${k}` as Key)}
              </Button>
            ))}
          </div>
        </div>
      )}
      {mine?.state === "failed" ? (
        <Notice kind="failed" title={t("notice.failed")}>
          {t("notice.failedBody", { what: mine.network ? t("notice.network") : `${mine.error ?? ""}` })}
        </Notice>
      ) : (
        last && (
          <Notice kind="refused" title={`${t(`board.try.${last.kind}` as Key)}: ${t("board.refused")}`} foot={<RefusalFoot code={last.code} name={last.name} pool={last.kind.startsWith("as") || last.kind === "again"} tx={last.tx} />}>
            {attemptText(last, t, c.days)}
          </Notice>
        )
      )}
    </>
  );
}
