// Which allowance an agent uses when its owner is a wallet on the site. Changing limits there opens a new allowance, so
// the agent moves to it by itself. Anyone can open an allowance naming any agent, so only the one owner's count.
import type { Postdated } from "@postdated/sdk";

export function follow(pd: Pick<Postdated, "getAllowance" | "findAllowances">, agent: string, owner: string, first?: bigint): () => Promise<bigint | undefined> {
  let id = first;
  return async () => {
    if (id !== undefined && !(await pd.getAllowance(id)).closed) return id;
    const open = (await pd.findAllowances({ agent, owner })).find((a) => !a.closed);
    // None open: keep the last one, so the agent can say its owner closed it.
    id = open?.id ?? id;
    return id;
  };
}
