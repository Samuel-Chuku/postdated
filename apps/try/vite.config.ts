import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const root = fileURLToPath(new URL("../..", import.meta.url));

export default defineConfig({
  plugins: [react()],
  define: { global: "globalThis" },
  // The app reads deployments/testnet.json at build time, from the repo root.
  server: { fs: { allow: [root] } },
  build: { target: "es2022", sourcemap: true },
});
