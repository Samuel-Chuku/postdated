/** The anchor's form link carries a token that runs out after ten minutes; past that its page is blank. */
const SPARE_S = 120;

/** Whether a form link still has time to be filled in. A link we can't read counts as used up. */
export function formLasts(url: string, nowMs = Date.now()): boolean {
  try {
    const part = new URL(url).searchParams.get("token")!.split(".")[1]!;
    const { exp } = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/"))) as { exp?: number };
    return typeof exp === "number" && exp - nowMs / 1000 > SPARE_S;
  } catch {
    return false;
  }
}
