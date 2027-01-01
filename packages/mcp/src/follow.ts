// Which allowance an agent uses when its owner is a wallet on the site. Changing limits there opens a new allowance, so
// the agent moves to it by itself. Anyone can open an allowance naming any agent, so only the one owner's count.
import { PostdatedError, type Postdated } from "@postdated/sdk";

export function follow(pd: Pick<Postdated, "getAllowance" | "findAllowances">, agent: string, owner: string, first?: bigint): () => Promise<bigint | undefined> {
  let id = first;
  /** A saved number can also be from an older contract, where it was another allowance or none. */
  const read = async (n: bigint) => {
    try {
      const a = await pd.getAllowance(n);
      return a.owner === owner && a.agent === agent ? a : undefined;
    } catch (e) {
      if (e instanceof PostdatedError && e.errorName === "NotFound") return undefined;
      throw e;
    }
  };
  return async () => {
    const known = id === undefined ? undefined : await read(id);
    if (known && !known.closed) return id;
    const open = (await pd.findAllowances({ agent, owner })).find((a) => !a.closed);
    // None open: keep the last one, so the agent can say its owner closed it.
    id = open?.id ?? (known ? id : undefined);
    return id;
  };
}
