#!/usr/bin/env node
// Drift checks: things that must agree across code, docs and deployments.
// Usage: node scripts/drift.mjs <errors|day-seconds|deployments|env|commands|links|demo-trace> [--external] [--strict]
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, dirname, resolve } from "node:path";

const root = resolve(dirname(new URL(import.meta.url).pathname), "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const SKIP = new Set(["node_modules", "target", "dist", ".git", ".vercel", "test-results"]);

function walk(dir, exts, out = []) {
  const abs = join(root, dir);
  if (!existsSync(abs)) return out;
  for (const name of readdirSync(abs)) {
    if (SKIP.has(name)) continue;
    const rel = join(dir, name);
    if (statSync(join(root, rel)).isDirectory()) walk(rel, exts, out);
    else if (exts.some((e) => name.endsWith(e))) out.push(rel);
  }
  return out;
}

const problems = [];
const fail = (msg) => problems.push(msg);

const checks = {
  // Every #[contracterror] enum matches the error lists in spec/postdated.md, name and number.
  errors() {
    const code = {};
    const refusals = [];
    for (const f of walk("contracts", [".rs"])) {
      const src = read(f);
      const re = /#\[contracterror\][\s\S]*?enum\s+(\w+)\s*\{([\s\S]*?)\}/g;
      for (const m of src.matchAll(re)) {
        const names = [...m[2].matchAll(/(\w+)\s*=\s*(\d+)/g)].map((x) => [x[1], Number(x[2])]);
        // The batch and allowance contracts' copies of the cheque and tab errors they can meet.
        if (m[1].endsWith("Refusal")) refusals.push([f, names, m[1] === "TabRefusal" ? "TabError" : "ChequeError"]);
        else code[m[1]] = Object.fromEntries(names);
      }
    }
    const spec = {};
    for (const m of read("spec/postdated.md").matchAll(/Errors \(`(\w+)`\):([^\n]+)/g)) {
      spec[m[1]] = Object.fromEntries([...m[2].matchAll(/(\d+) `(\w+)`/g)].map((x) => [x[2], Number(x[1])]));
    }
    for (const [f, names, theirs] of refusals) for (const [n, c] of names) if (spec[theirs]?.[n] !== c) fail(`${f}: its ${n} = ${c}, but ${theirs} has ${spec[theirs]?.[n]}`);
    for (const name of new Set([...Object.keys(code), ...Object.keys(spec)])) {
      if (name === "MockVenueError") continue;
      const a = JSON.stringify(Object.entries(code[name] ?? {}).sort());
      const b = JSON.stringify(Object.entries(spec[name] ?? {}).sort());
      if (a !== b) fail(`${name}: contract ${a} != spec ${b}`);
    }
  },

  // DAY_SECONDS is one number: every contract in the registry and the app use the network's value.
  "day-seconds"() {
    const d = JSON.parse(read("deployments/testnet.json"));
    for (const [name, c] of Object.entries(d.contracts)) {
      if (c.day_seconds !== undefined && c.day_seconds !== d.day_seconds) fail(`${name} day_seconds ${c.day_seconds} != network ${d.day_seconds}`);
    }
    for (const f of walk("apps", [".ts", ".tsx"]).concat(walk("packages", [".ts"]))) {
      if (/DAY_SECONDS\s*=\s*\d/.test(read(f))) fail(`${f} hardcodes DAY_SECONDS; read it from deployments/testnet.json`);
    }
  },

  // Every contract id mentioned anywhere is in the registry, and every registry id is in the README.
  deployments() {
    const d = JSON.parse(read("deployments/testnet.json"));
    const known = new Set(Object.values(d.contracts).map((c) => c.id).filter(Boolean));
    if (d.usdc?.contract) known.add(d.usdc.contract);
    const files = ["README.md", "submission.md", ...walk("apps", [".ts", ".tsx", ".json"]), ...walk("packages/sdk", [".ts", ".json"]), ...walk("packages/services", [".ts", ".json"])];
    for (const f of files) {
      if (!existsSync(join(root, f))) continue;
      for (const id of read(f).match(/\bC[A-Z2-7]{55}\b/g) ?? []) {
        if (!known.has(id)) fail(`${f} mentions ${id}, which is not in deployments/testnet.json`);
      }
    }
    const readme = existsSync(join(root, "README.md")) ? read("README.md") : "";
    for (const id of known) if (!readme.includes(id)) fail(`README.md is missing deployed id ${id}: run node scripts/gen.mjs`);
  },

  // Every env var the code reads is listed in .env.example.
  env() {
    const example = existsSync(join(root, ".env.example")) ? read(".env.example") : "";
    const listed = new Set([...example.matchAll(/^([A-Z0-9_]+)=/gm)].map((m) => m[1]));
    for (const f of walk("apps", [".ts", ".tsx"]).concat(walk("packages", [".ts"]))) {
      for (const m of read(f).matchAll(/(?:process\.env|import\.meta\.env)\.([A-Z0-9_]+)/g)) {
        if (!listed.has(m[1]) && !["NODE_ENV", "DEV", "PROD", "MODE"].includes(m[1])) fail(`${f} reads ${m[1]}, missing from .env.example`);
      }
    }
  },

  // Every `just <recipe>` and `pnpm <script>` named in the docs exists.
  commands() {
    const justfile = read("justfile");
    const recipes = new Set([...justfile.matchAll(/^([a-z][\w-]*)\b[^:\n]*:(?!=)/gm)].map((m) => m[1]).filter((r) => r !== "set"));
    const pkg = JSON.parse(read("package.json"));
    const scripts = new Set(Object.keys(pkg.scripts ?? {}));
    for (const f of ["README.md", "AGENTS.md", "CLAUDE.md", "submission.md"].filter((f) => existsSync(join(root, f)))) {
      for (const m of read(f).matchAll(/`just ([a-z][\w-]*)/g)) if (!recipes.has(m[1])) fail(`${f}: just ${m[1]} is not a recipe`);
      for (const m of read(f).matchAll(/`pnpm (?:run )?([a-z][\w:-]*)/g)) {
        if (!scripts.has(m[1]) && !["install", "i", "-r", "--filter", "dlx", "exec"].includes(m[1])) fail(`${f}: pnpm ${m[1]} is not a script`);
      }
    }
  },

  // Relative links in markdown point at files that exist; with --external, http links answer.
  async links() {
    const external = process.argv.includes("--external");
    for (const f of walk(".", [".md"])) {
      for (const m of read(f).matchAll(/\]\(([^)\s#]+)(#[^)]*)?\)/g)) {
        const target = m[1];
        if (/^https?:/.test(target)) {
          if (!external) continue;
          try {
            const r = await fetch(target, { method: "HEAD", redirect: "follow", signal: AbortSignal.timeout(10_000) });
            if (r.status >= 400 && r.status !== 405 && r.status !== 403) fail(`${f}: ${target} answered ${r.status}`);
          } catch (e) {
            fail(`${f}: ${target} unreachable (${e.name})`);
          }
        } else if (!/^(mailto:|data:)/.test(target) && !existsSync(join(root, dirname(f), target))) {
          // Files made later in the build (pitch, demo trace) only fail the full check.
          if (process.argv.includes("--strict")) fail(`${f}: broken link ${target}`);
          else console.warn(`  (not yet) ${f}: ${target}`);
        }
      }
    }
  },

  // The demo trace in docs/ was produced by the current contracts (nightly e2e rewrites it).
  "demo-trace"() {
    const trace = JSON.parse(read("docs/demo-trace.json"));
    const d = JSON.parse(read("deployments/testnet.json"));
    for (const [name, c] of Object.entries(d.contracts)) {
      if (c.wasm_hash && trace.wasm?.[name] && trace.wasm[name] !== c.wasm_hash) fail(`demo trace was made with an older ${name}`);
    }
    const age = Date.now() - Date.parse(trace.generated_at);
    if (!(age < 36 * 3600 * 1000)) fail("demo trace is older than 36 hours");
  },
};

const name = process.argv[2];
if (!checks[name]) {
  console.error(`unknown check ${name}; one of: ${Object.keys(checks).join(", ")}`);
  process.exit(2);
}
await checks[name]();
if (problems.length) {
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
