// When the owner has to say yes. One cheque now and then is what an allowance is for; several are how a limit gets worked
// around, so those wait for the person at the keyboard. The question goes to them, never to the assistant.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { formatUsdc } from "@postdated/sdk";

const DAY = 86_400;
/** One cheque in this long goes without asking. */
export const ALONE_S = 3_600;
/** How long the question waits for an answer. */
const ANSWER_MS = 5 * 60_000;

/** A cheque this agent wrote. */
export interface Wrote {
  /** Unix seconds. */
  at: number;
  amount: bigint;
  to?: string;
}

/** Why this cheque needs the owner's yes, in words for them, or undefined when it can just be written. */
export function whyAsk(next: { to: string; amount: bigint }, before: Wrote[], perCheque: bigint, now: number): string | undefined {
  const hour = before.filter((w) => w.at + ALONE_S > now);
  if (hour.length) {
    const total = hour.reduce((sum, w) => sum + w.amount, 0n);
    return `It already wrote ${hour.length === 1 ? "a cheque" : `${hour.length} cheques`} in the last hour, ${formatUsdc(total)} USDC in all.`;
  }
  const same = before.filter((w) => w.to === next.to && w.at + DAY > now).reduce((sum, w) => sum + w.amount, 0n);
  if (same > 0n && same + next.amount > perCheque)
    return `With this one, the same account gets ${formatUsdc(same + next.amount)} USDC in 24 hours. Your limit for one cheque is ${formatUsdc(perCheque)}.`;
  return undefined;
}

export type Answer = "yes" | "no" | "can't ask";

/** Asks the person using the assistant. Only their own yes counts: no answer, a closed dialog or an error is a no. */
export async function askOwner(server: McpServer, message: string): Promise<Answer> {
  if (!server.server.getClientCapabilities()?.elicitation?.form) return "can't ask";
  try {
    const r = await server.server.elicitInput(
      {
        mode: "form",
        message,
        requestedSchema: { type: "object", properties: { approve: { type: "boolean", title: "Approve", description: "Cheques can't be cancelled once written." } }, required: ["approve"] },
      },
      { timeout: ANSWER_MS },
    );
    return r.action === "accept" && r.content?.approve === true ? "yes" : "no";
  } catch {
    return "no";
  }
}
