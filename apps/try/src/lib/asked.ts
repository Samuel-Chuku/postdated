// Payment requests this browser has made. A request isn't on chain until someone pays it, so the only record is here.
import { readRequest } from "@postdated/sdk/request";

const KEY = "postdated.asked";
const MAX = 20;

export interface Asked {
  link: string;
  /** When it was first copied, in milliseconds. */
  at: number;
}

/** What a cheque must have to be the answer to a request. */
export interface Answer {
  payee: string;
  amount: bigint;
  memo: string;
  /** Unix seconds. */
  writtenAt?: number;
}

export function loadAsked(): Asked[] {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(all) ? all.filter((a): a is Asked => typeof a?.link === "string" && typeof a?.at === "number" && !!requestIn(a.link)) : [];
  } catch {
    return [];
  }
}

export function saveAsked(all: Asked[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(all.slice(0, MAX)));
  } catch {
    /* storage blocked: the link still works, it just isn't listed */
  }
}

/** Newest first. The same link copied again keeps its place. */
export function rememberAsked(link: string, now = Date.now()) {
  const all = loadAsked();
  if (!all.some((a) => a.link === link)) saveAsked([{ link, at: now }, ...all]);
}

export function requestIn(link: string) {
  const at = link.indexOf("#");
  const r = at < 0 ? undefined : readRequest(link.slice(at));
  return r === "broken" ? undefined : r;
}

/** A clock a little ahead of testnet's must not hide the answer. */
const SKEW_S = 120;

/** The requests nobody has paid yet. Each cheque answers one request, the oldest it fits. */
export function unanswered(asked: Asked[], cheques: Answer[]): Asked[] {
  const free = [...cheques];
  const paid = new Set<Asked>();
  for (const a of [...asked].sort((x, y) => x.at - y.at)) {
    const r = requestIn(a.link)!;
    const i = free.findIndex((c) => c.payee === r.to && c.amount === r.units && c.memo.trim() === r.memo && c.writtenAt !== undefined && c.writtenAt + SKEW_S >= a.at / 1000);
    if (i >= 0) {
      free.splice(i, 1);
      paid.add(a);
    }
  }
  return asked.filter((a) => !paid.has(a));
}
