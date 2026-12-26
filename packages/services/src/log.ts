/** The last `size` entries, newest first. In memory only: the guardian's log is a display. */
export class Ring<T> {
  private items: T[] = [];
  constructor(private readonly size: number) {}
  push(item: T) {
    this.items.unshift(item);
    if (this.items.length > this.size) this.items.length = this.size;
  }
  latest(n = this.size): T[] {
    return this.items.slice(0, n);
  }
}

/** One line for the console: no keys, no envelopes, no URLs. */
export function say(...parts: unknown[]) {
  const line = parts.map((p) => (typeof p === "string" ? p : JSON.stringify(p, (_, v) => (typeof v === "bigint" ? v.toString() : v)))).join(" ");
  console.log(`${new Date().toISOString()} ${line.replace(/https?:\/\/\S+/g, "<url>")}`);
}
