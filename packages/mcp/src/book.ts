// The last total of each tab, kept on this computer. A payer that forgot would sign a total it already used; a service
// that forgot couldn't collect. These lines hold no secret: each can only ever pay the service named in its tab.
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";

export interface Totals {
  /** What we signed for so far, by tab, in units. */
  signed: Record<string, string>;
  /** The best payment each payer gave us, by tab, as its one line of text. */
  got: Record<string, string>;
}

export interface Book {
  read(): Totals;
  write(t: Totals): void;
}

const empty = (): Totals => ({ signed: {}, got: {} });

export function memoryBook(t: Totals = empty()): Book {
  return { read: () => structuredClone(t), write: (next) => void (t = structuredClone(next)) };
}

/** `contract` is the tab contract: after a new one is deployed, old tab numbers mean nothing. */
export function fileBook(file: string, contract: string): Book {
  return {
    read() {
      if (!existsSync(file)) return empty();
      const saved = JSON.parse(readFileSync(file, "utf8")) as Totals & { contract?: string };
      return saved.contract === contract ? { signed: saved.signed, got: saved.got } : empty();
    },
    // Renamed into place, so stopping halfway never leaves half a file.
    write(t) {
      writeFileSync(`${file}.new`, `${JSON.stringify({ contract, ...t }, null, 2)}\n`, { mode: 0o600 });
      renameSync(`${file}.new`, file);
    },
  };
}
