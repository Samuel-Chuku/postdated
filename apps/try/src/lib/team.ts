// A team payment as pasted text, one person a line: account, amount, days, memo. A spreadsheet's tabs work too.
// The page checks here what the batch contract would refuse, so nothing is signed that can't go through.
import { BATCH_LIMITS, isAccountId, usdc } from "@postdated/sdk";
import { MIN_UNITS, cleanMemo } from "@postdated/sdk/request";

export const TEAM_MIN_DAYS = 7;
/** The cheque contract takes 180 days; a little less leaves time to sign on the demo clock. */
export const TEAM_MAX_DAYS = 170;

export type TeamProblem = "address" | "amount" | "tooLarge" | "days" | "twice" | "self";
export interface TeamRow {
  to: string;
  units?: bigint;
  days?: number;
  memo: string;
  problem?: TeamProblem;
}

/** Amounts are written one way in every language, 1250.50, so a comma is never taken for a decimal point. */
export function readTeam(text: string, payer?: string): TeamRow[] {
  const seen = new Set<string>();
  return text
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => {
      const sep = line.includes("\t") ? "\t" : line.includes(";") ? ";" : ",";
      const [to = "", amount = "", dayText = "", ...rest] = line.split(sep).map((c) => c.trim());
      const memo = cleanMemo(rest.join(sep === "\t" ? " " : `${sep} `)).trim();
      // "1,100,30": a thousands comma, which would read as 1 USDC in 100 days.
      const split = sep === "," && /^\d{3}$/.test(dayText) && /^\d{1,3}$/.test(rest[0] ?? "");
      const units = !split && /^\d{1,9}(\.\d{1,7})?$/.test(amount) ? usdc(amount) : undefined;
      const days = /^\d{1,3}$/.test(dayText) ? Number(dayText) : undefined;
      const key = `${to} ${days}`;
      const problem: TeamProblem | undefined = !isAccountId(to)
        ? "address"
        : to === payer
          ? "self"
          : units === undefined || units < MIN_UNITS
            ? "amount"
            : units > BATCH_LIMITS.payment
              ? "tooLarge"
              : days === undefined || days < TEAM_MIN_DAYS || days > TEAM_MAX_DAYS
                ? "days"
                : seen.has(key)
                  ? "twice"
                  : undefined;
      seen.add(key);
      return { to, units, days, memo, problem };
    });
}

export const teamTotal = (rows: TeamRow[]) => rows.reduce((sum, r) => sum + (r.units ?? 0n), 0n);
