// The cheques page's reads: recent cheques (with retry), the pool, today's quotes for the viewer's open
// cheques, and the selected cheque when it is older than the recent window.
import { useCallback, useEffect, useMemo, useState } from "react";
import { DemoAccounts, Status, type Cheque, type PoolState, type RecentCheque } from "@postdated/sdk";
import { net, pd } from "../lib/net.ts";
import { loadSession } from "../lib/session.ts";
import { loadAsked, requestIn } from "../lib/asked.ts";
import { useWallet } from "../lib/wallet.ts";

const READ_DEADLINE_MS = 10_000;
/** A failed read is tried again by itself this many times, this far apart. */
const RETRIES = 3;
const RETRY_MS = 3_000;

/** A cheque on screen: a recent one with its transactions, or one read by id without them. */
export interface Row {
  cheque: Cheque;
  writeTx?: string;
  writtenAt?: number;
  payee: string;
  closeTx?: string;
  soldFor?: bigint;
  cashTx?: string;
}

export function useCheques(selectedId?: string) {
  const session = useMemo(() => loadSession(), []);
  const demo = useMemo(() => (session.secrets ? new DemoAccounts(pd, session.secrets) : undefined), [session.secrets]);
  const { wallet, rev } = useWallet();
  // Their own accounts, and any other they asked to be paid at.
  const mineKey = useMemo(() => [...new Set([wallet?.address, demo?.address("payer"), demo?.address("receiver"), ...loadAsked().map((a) => requestIn(a.link)?.to)].filter(Boolean))].join(" "), [wallet?.address, demo]);
  const [newest, setRecent] = useState<Row[] | undefined>();
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    let live = true;
    setFailed(false);
    const timer = setTimeout(() => live && setFailed((f) => f || true), READ_DEADLINE_MS);
    let again: ReturnType<typeof setTimeout>;
    const read = (left: number) =>
      pd.cheques
        // The visitor's own cheques and the open one stay, however many others are newer.
        .recent({ limit: 24, keep: { id: selectedId ? BigInt(selectedId) : undefined, accounts: mineKey ? mineKey.split(" ") : [] } })
        .then((r: RecentCheque[]) => {
          if (!live) return;
          clearTimeout(timer);
          setRecent(r);
          setFailed(false);
        })
        .catch(() => {
          if (!live) return;
          if (left > 0) again = setTimeout(() => read(left - 1), RETRY_MS);
          else setFailed(true);
        });
    void read(RETRIES);
    return () => {
      live = false;
      clearTimeout(timer);
      clearTimeout(again);
    };
    // A cheque picked from the list is already in it.
  }, [tick, rev, mineKey]);

  // The day above comes quickly. The visitor's older cheques take a few seconds more, so they are read once, after it.
  const [older, setOlder] = useState<{ of: string; rows: Row[] } | undefined>();
  const ready = !!newest;
  useEffect(() => {
    if (!ready || !mineKey || older?.of === mineKey) return;
    let live = true;
    pd.chequeHistory(mineKey.split(" "))
      .then((rows) => live && setOlder({ of: mineKey, rows }))
      // Without them the list still has the last day.
      .catch(() => live && setOlder({ of: mineKey, rows: [] }));
    return () => {
      live = false;
    };
  }, [ready, mineKey, older?.of]);
  const looking = ready && !!mineKey && older?.of !== mineKey;
  const recent = useMemo(() => {
    if (!newest || older?.of !== mineKey) return newest;
    const have = new Set(newest.map((r) => String(r.cheque.id)));
    return [...newest, ...older.rows.filter((r) => !have.has(String(r.cheque.id)))].sort((a, b) => (a.cheque.id > b.cheque.id ? -1 : 1));
  }, [newest, older, mineKey]);

  const [pool, setPool] = useState<PoolState | undefined>();
  useEffect(() => {
    pd.poolState().then(setPool).catch(() => undefined);
  }, [tick, rev]);

  // The selected cheque, when it isn't among the recent ones or testnet's history is slow: read it by id,
  // without its transactions.
  const inRecent = recent?.find((r) => r.cheque.id.toString() === selectedId);
  const [extra, setExtra] = useState<{ id: string; row?: Row; missing?: boolean } | undefined>();
  useEffect(() => {
    if (!selectedId || (!recent && !failed) || inRecent || extra?.id === selectedId) return;
    let live = true;
    pd.getCheque(BigInt(selectedId))
      .then((c) => live && setExtra({ id: selectedId, row: { cheque: c, payee: c.holder } }))
      .catch((e) => live && setExtra({ id: selectedId, missing: (e as { errorName?: string }).errorName === "NotFound" }));
    return () => {
      live = false;
    };
  }, [selectedId, recent, failed, inRecent, extra?.id]);
  const selected: Row | undefined = inRecent ?? (extra?.id === selectedId ? extra?.row : undefined);
  const notFound = !!selectedId && extra?.id === selectedId && extra.missing;

  // Today's Cash now value of the viewer's open cheques, for the holder's stat sentence.
  const me = wallet?.address ?? demo?.address("receiver");
  const mineOpen = useMemo(
    () => (recent ?? []).filter((r) => me && r.cheque.holder === me && r.cheque.status === Status.Open),
    [recent, me],
  );
  const [worth, setWorth] = useState<bigint | undefined>();
  useEffect(() => setWorth(undefined), [me]);
  useEffect(() => {
    if (!recent) return;
    let live = true;
    Promise.all(mineOpen.map((r) => pd.quote(BigInt(r.cheque.id)).then((q) => q.price).catch(() => BigInt(r.cheque.amount))))
      .then((ps) => live && setWorth(ps.reduce((a, b) => a + b, 0n)))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [recent, mineOpen]);

  return { session, demo, wallet, recent, looking, failed, refresh, pool, selected, notFound, worth, poolAddress: net.contracts.pool };
}
