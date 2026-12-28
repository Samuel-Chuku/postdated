// The cheques page's reads: recent cheques (with retry), the pool, today's quotes for the viewer's open
// cheques, and the selected cheque when it is older than the recent window.
import { useCallback, useEffect, useMemo, useState } from "react";
import { DemoAccounts, Status, type Cheque, type PoolState, type RecentCheque } from "@postdated/sdk";
import { net, pd } from "../lib/net.ts";
import { loadSession } from "../lib/session.ts";
import { useWallet } from "../lib/wallet.ts";

const READ_DEADLINE_MS = 10_000;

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
  const [recent, setRecent] = useState<Row[] | undefined>();
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    let live = true;
    setFailed(false);
    const timer = setTimeout(() => live && setFailed((f) => f || true), READ_DEADLINE_MS);
    pd.cheques
      .recent({ limit: 24 })
      .then((r: RecentCheque[]) => {
        if (!live) return;
        clearTimeout(timer);
        setRecent(r);
        setFailed(false);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [tick, rev]);

  const [pool, setPool] = useState<PoolState | undefined>();
  useEffect(() => {
    pd.poolState().then(setPool).catch(() => undefined);
  }, [tick, rev]);

  // The selected cheque, when it isn't among the recent ones: read it by id (without its transactions).
  const inRecent = recent?.find((r) => r.cheque.id.toString() === selectedId);
  const [extra, setExtra] = useState<{ id: string; row?: Row; missing?: boolean } | undefined>();
  useEffect(() => {
    if (!selectedId || !recent || inRecent || extra?.id === selectedId) return;
    let live = true;
    pd.getCheque(BigInt(selectedId))
      .then((c) => live && setExtra({ id: selectedId, row: { cheque: c, payee: c.holder } }))
      .catch((e) => live && setExtra({ id: selectedId, missing: (e as { errorName?: string }).errorName === "NotFound" }));
    return () => {
      live = false;
    };
  }, [selectedId, recent, inRecent, extra?.id]);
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

  return { session, demo, wallet, recent, failed, refresh, pool, selected, notFound, worth, poolAddress: net.contracts.pool };
}
