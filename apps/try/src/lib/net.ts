// The one Postdated client this page uses, configured from the deployments registry at build time.
import dep from "../../../../deployments/testnet.json" with { type: "json" };
import { Postdated, networkFrom } from "@postdated/sdk";

export const net = networkFrom(dep);
export const pd = new Postdated(net);
export const deployments = dep;
