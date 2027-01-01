// Network config, read from a deployments registry (deployments/<network>.json).
// Nothing here is hardcoded per network except the public service URLs.

export interface Deployments {
  network: string;
  rpc: string;
  passphrase: string;
  day_seconds: number;
  usdc: { asset: string; contract: string };
  anchor?: { home_domain: string; sep24: string };
  contracts: Record<string, { id: string; kind?: string; deploy_tx?: string; wasm_hash?: string }>;
}

export interface Network {
  name: string;
  rpcUrl: string;
  passphrase: string;
  /** Length of one protocol day in seconds (4 on testnet, 86400 on mainnet). */
  daySeconds: number;
  friendbotUrl?: string;
  explorer: string;
  usdc: { code: string; issuer: string; contract: string };
  contracts: { cheque: string; pool: string; tap: string; batch: string; tab: string; allowance: string; venue: string };
  venueKind: "mock" | "blend";
  /** The SEP-24 anchor's home domain, where there is one. */
  anchor?: string;
}

const FRIENDBOT: Record<string, string> = { testnet: "https://friendbot.stellar.org" };

export function networkFrom(dep: Deployments): Network {
  const [code, issuer] = dep.usdc.asset.split(":");
  const need = (name: string) => {
    const id = dep.contracts[name]?.id;
    if (!id) throw new Error(`deployments: ${name} is not deployed on ${dep.network}`);
    return id;
  };
  if (!code || !issuer) throw new Error(`deployments: usdc.asset must be CODE:ISSUER`);
  if (!(dep.day_seconds > 0)) throw new Error(`deployments: day_seconds must be positive`);
  return {
    name: dep.network,
    rpcUrl: dep.rpc,
    passphrase: dep.passphrase,
    daySeconds: dep.day_seconds,
    friendbotUrl: FRIENDBOT[dep.network],
    explorer: `https://stellar.expert/explorer/${dep.network}`,
    usdc: { code, issuer, contract: dep.usdc.contract },
    contracts: { cheque: need("cheque"), pool: need("pool"), tap: need("tap"), batch: need("batch"), tab: need("tab"), allowance: need("allowance"), venue: need("venue") },
    venueKind: dep.contracts.venue?.kind === "blend" ? "blend" : "mock",
    anchor: dep.anchor?.home_domain,
  };
}

export const txUrl = (net: Network, hash: string) => `${net.explorer}/tx/${hash}`;
export const accountUrl = (net: Network, address: string) =>
  `${net.explorer}/${address.startsWith("C") ? "contract" : "account"}/${address}`;
