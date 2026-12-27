// The story so far: a try session's receipts and refusals as story-log rows, oldest first.
// Shared by the try page and the cheques page, so a transaction reads the same in both.
import type { Session } from "../lib/session.ts";
import type { Key } from "../i18n/index.tsx";
import type { StoryRow } from "../ui/StoryLog.tsx";

export type T = (k: Key, v?: Record<string, string | number>) => string;

export function storyRows(session: Session, t: T, fig: (u: bigint) => string, dueDay: number, receiverName: string): (StoryRow & { at: number })[] {
  const settledTo = session.settled?.holder === "receiver" ? receiverName : t("names.poolThe");
  const rows: (StoryRow & { at: number })[] = (session.receipts ?? []).map((r, i) => {
    const amount = r.amount ? fig(BigInt(r.amount)) : "";
    const row = (k: string, vars: Record<string, string | number> = {}) => ({
      key: `${r.kind}-${i}`,
      at: r.at,
      mark: "done" as const,
      title: t(`story.${k}.title` as Key, vars),
      text: t(`story.${k}.text` as Key, vars),
      tx: r.hash || undefined,
    });
    switch (r.kind) {
      case "fund":
        return row("fund");
      case "open":
        return row("open");
      case "claim-payer":
        return row("claimPayer", { amount });
      case "claim-saver":
        return row("claimSaver", { amount });
      case "write":
        return row("write", { id: r.id ?? "", amount, due: dueDay });
      case "deposit":
        return row("deposit", { amount });
      case "cash":
        return row("cash", { id: r.id ?? "", amount });
      case "settle":
        return row("settle", { id: r.id ?? "", amount, who: settledTo, due: dueDay });
      case "withdraw":
        return row("withdraw", { amount });
      case "ice":
        return row("ice");
      case "unpark":
        return row("unpark", { amount });
      case "bank":
        return row("bank", { amount });
    }
  });
  if (session.refusal)
    rows.push({ key: "refused-cancel", at: session.refusal.at, mark: "refused", title: t("story.cancel.title"), text: t("story.cancel.text"), chip: t("story.nothing") });
  if (session.guardian?.refusal)
    rows.push({ key: "refused-park", at: session.guardian.refusal.at, mark: "refused", title: t("story.park.title"), text: t("story.park.text"), chip: t("story.nothing") });
  return rows.sort((a, b) => a.at - b.at);
}
