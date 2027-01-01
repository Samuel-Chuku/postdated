// Tabs: what an agent does after open_tab, and what a service does with the payments it's given. Signing and checking
// happen here, off chain; the tab contract decides what they're worth.
import { Keypair, PostdatedError, checkTabPayment, formatUsdc, readTabPayment, signTab, tabPaymentText, txUrl, usdc, type Postdated, type Tab, type TabPayment } from "@postdated/sdk";
import { cleanMemo } from "@postdated/sdk/request";
import type { Book } from "./book.ts";

export interface TabDesk {
  pay(tab: string, amount: string): Promise<object>;
  take(payment: string, price: string): Promise<object>;
  list(allowanceTabs: bigint[]): Promise<object>;
  end(tab: string, keepOpen: boolean): Promise<object>;
  /** Collects from every tab whose payer is leaving. Returns the tabs it collected. */
  collectLeaving(): Promise<string[]>;
}

const most = (a: bigint, b: bigint) => (a > b ? a : b);

export function tabDesk(o: { pd: Postdated; agent: Keypair; book: Book; inTurn: <T>(send: () => Promise<T>) => Promise<T>; refuse: (why: string) => Error }): TabDesk {
  const { pd, agent, book, inTurn, refuse } = o;
  const me = agent.publicKey();
  const mine = (t: Tab) => Buffer.from(t.key).equals(agent.rawPublicKey());

  const given = (tab: string): TabPayment | undefined => {
    const line = book.read().got[tab];
    return line === undefined ? undefined : readTabPayment(line);
  };
  const signedFor = (t: Tab) => most(BigInt(book.read().signed[String(t.id)] ?? 0), BigInt(t.taken));
  const until = (t: Tab) => new Date(Number(t.leaves) * 1000).toISOString();

  const describe = (t: Tab, now: number) => {
    const payer = mine(t);
    const total = payer ? signedFor(t) : most(given(String(t.id))?.total ?? 0n, BigInt(t.taken));
    const leaving = !t.closed && BigInt(t.leaves) !== 0n;
    return {
      tab: String(t.id),
      ...(payer ? { you_pay: t.to } : { pays_you: true }),
      holds_usdc: formatUsdc(BigInt(t.amount)),
      [payer ? "signed_for_usdc" : "earned_usdc"]: formatUsdc(total),
      collected_usdc: formatUsdc(BigInt(t.taken)),
      left_usdc: formatUsdc(BigInt(t.amount) - total),
      state: t.closed ? "closed" : !leaving ? "open" : Number(t.leaves) > now ? `closing: the service can collect until ${until(t)}` : "closing: the waiting period is over, so end_tab brings the rest back",
      memo: cleanMemo(t.memo),
    };
  };

  const collect = (p: TabPayment) => inTurn(() => pd.collectTab(agent, p));

  return {
    async pay(id, amount) {
      const t = await pd.getTab(BigInt(id));
      if (!mine(t)) throw refuse("This tab isn't yours to pay from.");
      if (t.closed) throw refuse("This tab is closed. Nothing was signed.");
      if (BigInt(t.leaves) !== 0n) throw refuse("This tab is being closed, so the service won't take more from it. Nothing was signed.");
      const units = usdc(amount);
      if (units <= 0n) throw refuse("The amount must be more than zero.");
      // Read and saved with nothing in between, so two calls at once can't sign the same total.
      const all = book.read();
      const before = most(BigInt(all.signed[id] ?? 0), BigInt(t.taken));
      const total = before + units;
      if (total > BigInt(t.amount)) throw refuse(`This tab has ${formatUsdc(BigInt(t.amount) - before)} USDC left. Nothing was signed. A new tab needs its own open_tab.`);
      all.signed[id] = String(total);
      book.write(all);
      return {
        payment: tabPaymentText(signTab(pd.net, agent, t.id, total)),
        pays_usdc: formatUsdc(units),
        total_so_far_usdc: formatUsdc(total),
        left_usdc: formatUsdc(BigInt(t.amount) - total),
        next: "Give the payment line to the service exactly as it is. If you don't hear back, send the same line again: signing a new one pays twice.",
      };
    },

    async take(line, price) {
      const p = readTabPayment(line);
      if (!p) throw refuse("That isn't a payment from a tab. It looks like tab.12.300000. and a signature.");
      const t = await pd.getTab(p.tab);
      const id = String(p.tab);
      const all = book.read();
      const had = all.got[id] === undefined ? 0n : (readTabPayment(all.got[id])?.total ?? 0n);
      let adds: bigint;
      try {
        adds = checkTabPayment(pd.net, t, p, { me, had, price: usdc(price) });
      } catch (e) {
        throw refuse(`Not paid. ${(e as Error).message} Don't do the work.`);
      }
      all.got[id] = tabPaymentText(p);
      book.write(all);
      return { accepted: true, tab: id, adds_usdc: formatUsdc(adds), earned_so_far_usdc: formatUsdc(p.total), left_usdc: formatUsdc(BigInt(t.amount) - p.total), next: "Do the work. end_tab collects everything earned, in one transaction, whenever you want it." };
    },

    async list(allowanceTabs) {
      const { got, signed } = book.read();
      // Changing its limits gives the agent a new allowance, so its own older tabs are only in the book.
      const ids = [...new Set([...allowanceTabs.map(String), ...Object.keys(signed), ...Object.keys(got)])];
      const now = await pd.chainTime();
      const tabs = await Promise.all(ids.map((id) => pd.getTab(BigInt(id))));
      // A closed tab stays here only while something is still to come back from it.
      return { tabs: tabs.filter((t) => !t.closed || allowanceTabs.some((a) => a === BigInt(t.id))).map((t) => describe(t, now)) };
    },

    async end(id, keepOpen) {
      const t = await pd.getTab(BigInt(id));
      const now = await pd.chainTime();
      if (t.to === me) {
        const last = given(id);
        const fresh = last && last.total > BigInt(t.taken) ? last : undefined;
        if (t.closed) throw refuse("This tab is closed already, and it paid you everything you collected.");
        const due = formatUsdc((fresh?.total ?? BigInt(t.taken)) - BigInt(t.taken));
        if (keepOpen) {
          if (!fresh) throw refuse("There's nothing new to collect from this tab.");
          const r = await collect(fresh);
          return { tab: id, collected_usdc: formatUsdc(r.value), still_open: true, transaction: txUrl(pd.net, r.hash) };
        }
        const r = await inTurn(() => pd.endTab(agent, t.id, fresh));
        return { tab: id, collected_usdc: due, closed: true, went_back_to_the_payer_usdc: formatUsdc(r.value), transaction: txUrl(pd.net, r.hash) };
      }
      if (!mine(t)) throw refuse("This tab isn't yours.");
      if (t.closed || (BigInt(t.leaves) !== 0n && now >= Number(t.leaves))) {
        const r = await inTurn(() => pd.endTab(agent, t.id));
        return { tab: id, closed: true, came_back_usdc: formatUsdc(r.value), transaction: txUrl(pd.net, r.hash) };
      }
      if (BigInt(t.leaves) !== 0n) return { tab: id, closed: false, service_can_collect_until: until(t), next: "Call end_tab again after that time to bring the rest back." };
      const r = await inTurn(() => pd.leaveTab(agent, t.id));
      return { tab: id, closed: false, service_can_collect_until: new Date(r.value * 1000).toISOString(), transaction: txUrl(pd.net, r.hash), next: "The service gets this time to collect what you signed for. Call end_tab again after it to bring the rest back." };
    },

    async collectLeaving() {
      const done: string[] = [];
      for (const [id, line] of Object.entries(book.read().got)) {
        const last = readTabPayment(line);
        try {
          const t = await pd.getTab(BigInt(id));
          if (!last || t.closed || BigInt(t.leaves) === 0n || last.total <= BigInt(t.taken)) continue;
          await collect(last);
          done.push(id);
        } catch (e) {
          // Testnet didn't answer, or someone else just collected it: the next look decides.
          if (!(e instanceof PostdatedError)) throw e;
        }
      }
      return done;
    },
  };
}
