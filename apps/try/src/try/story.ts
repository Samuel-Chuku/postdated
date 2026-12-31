// The story so far: a try session's receipts and refusals as story-log rows, oldest first (the log turns them round).
// Shared by the try page and the cheques page, so a transaction reads the same in both.
import type { Session } from "../lib/session.ts";
import type { Key } from "../i18n/index.tsx";
import type { StoryFilterText, StoryRow } from "../ui/StoryLog.tsx";
import type { StoryWho } from "../ui/story-order.ts";

export type T = (k: Key, v?: Record<string, string | number>) => string;

export const storyFilter = (t: T): StoryFilterText => ({
  button: t("story.filter.button"),
  order: t("story.filter.order"),
  newest: t("story.filter.newest"),
  oldest: t("story.filter.oldest"),
  who: t("story.filter.who"),
  everyone: t("story.filter.everyone"),
  names: { payer: t("names.payer"), receiver: t("names.receiver"), saver: t("names.saver"), guardian: t("names.guardian") },
});

export function storyRows(session: Session, t: T, fig: (u: bigint) => string, dueDay: number, receiverName: string): (StoryRow & { at: number })[] {
  const settledTo = session.settled?.holder === "receiver" ? receiverName : t("names.poolThe");
  const rows: (StoryRow & { at: number })[] = (session.receipts ?? []).map((r, i) => {
    const amount = r.amount ? fig(BigInt(r.amount)) : "";
    const row = (who: StoryWho[], k: string, vars: Record<string, string | number> = {}) => ({
      who,
      key: `${r.kind}-${i}`,
      at: r.at,
      mark: "done" as const,
      title: t(`story.${k}.title` as Key, vars),
      text: t(`story.${k}.text` as Key, vars),
      tx: r.hash || undefined,
    });
    switch (r.kind) {
      case "fund":
        return row(["payer", "receiver", "saver"], "fund");
      case "open":
        return row(["payer", "receiver", "saver"], "open");
      case "claim-payer":
        return row(["payer"], "claimPayer", { amount });
      case "claim-saver":
        return row(["saver"], "claimSaver", { amount });
      case "write":
        return row(["payer", "receiver"], "write", { id: r.id ?? "", amount, due: dueDay });
      case "team":
        return row(["payer", "receiver", "saver"], "team", { n: r.count ?? 0, amount });
      case "deposit":
        return row(["saver"], "deposit", { amount });
      case "cash":
        return row(["receiver", "saver"], "cash", { id: r.id ?? "", amount });
      case "settle":
        return row([session.settled?.holder === "receiver" ? "receiver" : "saver"], "settle", { id: r.id ?? "", amount, who: settledTo, due: dueDay });
      case "withdraw":
        return row(["saver"], "withdraw", { amount });
      case "ice":
        return row(["guardian"], "ice");
      case "unpark":
        return row(["guardian"], "unpark", { amount });
      case "bank":
        return row(["receiver"], "bank", { amount });
    }
  });
  if (session.refusal)
    rows.push({ key: "refused-cancel", who: ["payer"], at: session.refusal.at, mark: "refused", title: t("story.cancel.title"), text: t("story.cancel.text"), chip: t("story.nothing") });
  if (session.guardian?.refusal)
    rows.push({ key: "refused-park", who: ["guardian"], at: session.guardian.refusal.at, mark: "refused", title: t("story.park.title"), text: t("story.park.text"), chip: t("story.nothing") });
  return rows.sort((a, b) => a.at - b.at);
}
