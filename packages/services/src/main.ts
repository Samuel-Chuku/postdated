// Starts whichever services have keys: the guardian (GUARDIAN_*), the demo admin (DEMO_ADMIN_*), and the house
// bot and keeper (HOUSE_*).
import { Postdated } from "@postdated/sdk";
import { loadConfig } from "./config.ts";
import { DemoAdmin } from "./demo-admin.ts";
import { Guardian } from "./guardian.ts";
import { House, keeperKey } from "./house.ts";
import { Keeper } from "./keeper.ts";
import { say } from "./log.ts";
import { server } from "./server.ts";
import { Watch } from "./watch.ts";

const cfg = loadConfig();
const pd = new Postdated(cfg.net);

let guardian: Guardian | undefined;
if (cfg.guardian) {
  const pool = await pd.pool().config();
  const expected = (pool.result as { guardian: string; max_venue_bps: number }).guardian;
  if (expected !== cfg.guardian.publicKey()) throw new Error("the guardian key isn't the pool's guardian");
  guardian = new Guardian(pd, cfg.guardian, BigInt((pool.result as { max_venue_bps: number }).max_venue_bps));
  guardian.start();
}
const admin = cfg.demoAdmin ? new DemoAdmin(pd, cfg.demoAdmin) : undefined;
const house = cfg.house ? new House(pd, cfg.house) : undefined;
house?.start();
const keeper = cfg.house ? new Keeper(pd, keeperKey(cfg.house)) : undefined;
keeper?.start();
const watch = cfg.watch ? new Watch(pd, cfg.net, cfg.watch) : undefined;
watch?.start();

server(cfg, guardian, admin, house, watch, keeper).listen(cfg.port, () => {
  say(`services on :${cfg.port} · guardian ${guardian ? "on" : "off"} · demo admin ${admin ? "on" : "off"} · house ${house ? "on" : "off"} · keeper ${keeper ? "on" : "off"} · watch ${watch ? `on, alerts ${watch.alerts}` : "off"} · venue ${cfg.net.venueKind}`);
});
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => process.exit(0));
