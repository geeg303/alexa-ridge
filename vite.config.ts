import { defineConfig } from "vite";
import preact from "@preact/preset-vite";

export default defineConfig({
  plugins: [preact()],
  server: { port: 5173 },
  // three.js in its own chunk (M9.5): it changes only on dependency updates, so browsers keep it cached across releases
  // the app chunk (~1 MB, ~260 KB gzipped) is mostly content data that's needed at startup; warn above that
  build: {
    chunkSizeWarningLimit: 1100,
    rolldownOptions: { output: { codeSplitting: { groups: [{ name: "three", test: /node_modules[\\/]three[\\/]/ }] } } },
  },
  test: { include: ["tests/**/*.test.ts"], environment: "node" },
} as any);
