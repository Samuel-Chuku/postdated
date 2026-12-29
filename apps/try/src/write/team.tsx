// /write for several people: a pasted list becomes one cheque each, with its own amount and date, all written in one
// transaction by the batch contract. The drawer shows the cheque on the chosen line: a Draft, then Pending, then Locked.
import { useEffect, useMemo, useState } from "react";
import { BATCH_LIMITS } from "@postdated/sdk";
import { walletError } from "../app/WalletStrip.tsx";
import { Button } from "../ui/Button.tsx";
import { Cheque } from "../ui/Cheque.tsx";
import { TextArea } from "../ui/Fields.tsx";
import { Id, shortId } from "../ui/Id.tsx";
import { Notice } from "../ui/Notice.tsx";
import { formatUsdc } from "../ui/money.ts";
import { useUiText } from "../ui/text.tsx";
import { useI18n } from "../i18n/index.tsx";
import { net, pd } from "../lib/net.ts";
import { loadSession, saveSession } from "../lib/session.ts";
import { TEAM_MAX_DAYS, TEAM_MIN_DAYS, readTeam, teamTotal, type TeamRow } from "../lib/team.ts";
import { walletMoved } from "../lib/wallet.ts";
import { PayFrom, type Payer } from "./payer.tsx";
import "./team.css";

const RETRY_MS = 4000;

type Phase = { at: "form" } | { at: "pending" } | { at: "done"; ids: string[]; hash: string; rows: TeamRow[] } | { at: "failed"; name?: string };

export function useTeam(payer: Payer) {
  const { t } = useI18n();
  const ui = useUiText();
  const fig = (u: bigint) => formatUsdc(u, ui.group, ui.decimal);
  const { demo, rev, byWallet, signer, balance } = payer;

  const [text, setText] = useState("");
  const [phase, setPhase] = useState<Phase>({ at: "form" });
  const [picked, setPicked] = useState(0);
  const typed = useMemo(() => readTeam(text, payer.id), [text, payer.id]);
  const rows = phase.at === "done" ? phase.rows : typed;
  const total = teamTotal(rows);

  // Every account must be able to hold USDC before anything is signed, or its cheque could never pay.
  const [trust, setTrust] = useState<Record<string, boolean>>({});
  const [slow, setSlow] = useState(0);
  const tooMany = typed.length > BATCH_LIMITS.payments;
  const unchecked = tooMany ? "" : [...new Set(typed.filter((r) => r.problem !== "address").map((r) => r.to))].filter((to) => !(to in trust)).join(" ");
  useEffect(() => {
    if (!unchecked) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    void Promise.allSettled(unchecked.split(" ").map(async (to) => [to, await pd.canReceiveUsdc(to)] as const)).then((all) => {
      if (!live) return;
      const found = all.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
      if (found.length) setTrust((known) => ({ ...known, ...Object.fromEntries(found) }));
      if (found.length < all.length) timer = setTimeout(() => live && setSlow((n) => n + 1), RETRY_MS);
      else setSlow(0);
    });
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [unchecked, slow]);
  // An account that couldn't hold USDC may have been set up since: look again when the wallet's account moves.
  useEffect(() => setTrust((known) => Object.fromEntries(Object.entries(known).filter(([, ok]) => ok))), [rev]);

  const problemOf = (r: TeamRow) => r.problem ?? (trust[r.to] === false ? ("trust" as const) : undefined);
  const wrong = typed.some(problemOf);
  const over = total > BATCH_LIMITS.total;
  const short = balance !== undefined && total > balance;
  const blocked = !typed.length
    ? t("team.empty")
    : tooMany
      ? t("team.tooMany", { n: BATCH_LIMITS.payments })
      : wrong
        ? t("team.fixLines")
        : over
          ? t("team.tooMuch", { amount: fig(BATCH_LIMITS.total) })
          : short
            ? t("team.short", { amount: fig(balance) })
            : unchecked
              ? t(slow ? "team.checkFailed" : "team.checking")
              : undefined;

  const example = () => {
    if (!demo) return;
    const [ada, saver] = [demo.address("receiver"), demo.address("saver")];
    setText([`${ada}, 250, 30, Design work, part 1`, `${ada}, 350, 60, Design work, part 2`, `${saver}, 450.50, 90, Bookkeeping`].join("\n"));
    setPicked(0);
  };

  const submit = async () => {
    if (!signer || blocked || phase.at === "pending") return;
    const sent = typed;
    setPhase({ at: "pending" });
    try {
      const start = await pd.dueIn(0);
      const r = await pd.writeAll(
        signer,
        sent.map((p) => ({ to: p.to, amount: p.units!, due: start + BigInt(Math.round(p.days! * net.daySeconds)), memo: p.memo })),
      );
      const ids = r.value.map(String);
      if (byWallet) walletMoved();
      else {
        const s = loadSession();
        saveSession({ ...s, receipts: [...(s.receipts ?? []), ...ids.map((id, i) => ({ kind: "write" as const, hash: r.hash, at: Date.now(), id, amount: sent[i]!.units!.toString() }))] });
      }
      setPhase({ at: "done", ids, hash: r.hash, rows: sent });
      payer.refresh();
    } catch (e) {
      setPhase({ at: "failed", name: (e as { errorName?: string }).errorName });
    }
  };
  const again = () => {
    setPhase({ at: "form" });
    setText("");
    setPicked(0);
  };

  const names: Record<string, string> = demo ? { [demo.address("receiver")]: t("names.receiver"), [demo.address("saver")]: t("names.saver") } : {};
  const nameOf = (r?: TeamRow) => (!r || r.problem === "address" ? t("write.someone") : (names[r.to] ?? shortId(r.to)));
  const at = Math.min(picked, Math.max(rows.length - 1, 0));
  const shown = rows[at];
  const id = phase.at === "done" ? phase.ids[at] : undefined;
  const drawer = (
    <div className="pd-write__drawer">
      <h2 className="pd-write__dtitle">{id ? t("cheques.drawer.title", { id }) : t("write.drawerTitle")}</h2>
      <Cheque
        state={id ? "locked" : phase.at === "pending" ? "pending" : "draft"}
        number={id}
        writeTx={phase.at === "done" ? phase.hash : undefined}
        payee={nameOf(shown)}
        payer={byWallet && payer.id ? shortId(payer.id) : t("names.payer")}
        payerId={payer.id}
        amount={shown?.units ?? 0n}
        memo={shown?.memo || undefined}
        dueDay={shown?.days ?? 30}
        contractId={net.contracts.cheque}
        linkNumber={!!id}
      />
      {id ? (
        <Button kind="outline" size="md" href={`/cheques/${id}`} arrow>
          {t("team.open", { id })}
        </Button>
      ) : (
        <p className="pd-write__hint">{phase.at === "pending" ? t("team.pending") : t("team.hint")}</p>
      )}
    </div>
  );

  const form = (
    <div className="pd-write__form pd-team">
      {phase.at !== "done" && <PayFrom payer={payer} disabled={phase.at === "pending"} />}
      {phase.at === "done" ? (
        <Notice kind="info" title={t("team.doneTitle", { n: rows.length })}>
          {t("team.done", { amount: fig(total) })}
          <span className="pd-write__tx">
            {t("team.tx")} <Id value={phase.hash} kind="tx" copy={false} />
          </span>
        </Notice>
      ) : (
        <>
          <TextArea label={t("team.list")} value={text} onChange={setText} placeholder={"G…, 1250.50, 30, December"} help={t("team.listHelp")} disabled={phase.at === "pending"} />
          {demo && !text && (
            <div className="pd-team__example">
              <Button kind="outline" size="md" onClick={example}>
                {t("team.example")}
              </Button>
              <span className="pd-input__help">{t("team.exampleHelp")}</span>
            </div>
          )}
        </>
      )}

      {rows.length > 0 && (
        <section className="pd-list pd-team__list" aria-label={t("team.list")}>
          <ol className="pd-list__rows">
            {rows.slice(0, BATCH_LIMITS.payments + 5).map((r, i) => {
              const problem = phase.at === "done" ? undefined : problemOf(r);
              const written = phase.at === "done" ? phase.ids[i] : undefined;
              return (
                <li key={i}>
                  <button type="button" className="pd-list__row pd-team__row" aria-pressed={i === at} aria-label={`${t("team.show", { n: i + 1 })}: ${nameOf(r)}, ${r.units ? fig(r.units) : "-"} USDC${problem ? `. ${t(`team.problem.${problem}`, { min: TEAM_MIN_DAYS, max: TEAM_MAX_DAYS })}` : ""}`} onClick={() => setPicked(i)}>
                    <span className="pd-list__no">{written ?? i + 1}</span>
                    <span className="pd-list__who">
                      <span className="pd-list__name">{r.problem === "address" ? r.to.slice(0, 24) || "-" : nameOf(r)}</span>
                      {r.memo && <span className="pd-list__sub">{r.memo}</span>}
                    </span>
                    <span className="pd-team__due">{r.days !== undefined ? t("team.dueIn", { n: r.days }) : "-"}</span>
                    <span className={`pd-list__amount pd-tab${written ? " is-locked" : ""}`}>{r.units !== undefined ? fig(r.units) : "-"}</span>
                    {problem && <span className="pd-team__problem">{t(`team.problem.${problem}`, { min: TEAM_MIN_DAYS, max: TEAM_MAX_DAYS })}</span>}
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      )}
      {rows.length > 0 && phase.at !== "done" && (
        <p className="pd-team__total">
          <strong>{t("team.total", { n: rows.length, amount: fig(total) })}</strong>
          {balance !== undefined && !short && <span className="pd-input__help">{t("team.balance", { amount: fig(balance) })}</span>}
        </p>
      )}
      {phase.at === "failed" && (
        <Notice kind="failed" title={t("notice.failed")}>
          {walletError(t, phase.name) ?? t("team.error")}
        </Notice>
      )}
      <div className="pd-write__actions">
        {phase.at === "done" ? (
          <Button kind="outline" onClick={again}>
            {t("team.another")}
          </Button>
        ) : (
          <Button busy={phase.at === "pending"} busyLabel={t("team.busy")} disabled={!!blocked} reason={blocked} onClick={() => void submit()}>
            {t("team.cta")}
          </Button>
        )}
      </div>
    </div>
  );
  return { form, drawer, pending: phase.at === "pending" };
}
