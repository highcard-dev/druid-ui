import { defineConfig } from "vite";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import manifest from "./package.json";

const transpiler = createHash("sha256")
  .update(manifest.dependencies["@bytecodealliance/jco-transpile"])
  .update(
    readFileSync(new URL("./src/bridge/transpile.worker.ts", import.meta.url)),
  )
  .update(readFileSync(new URL("./src/bridge/scheduler.ts", import.meta.url)))
  .digest("hex");

export default defineConfig({
  define: { __DRUID_TRANSPILER__: JSON.stringify(transpiler) },
  base: "./",
  build: {
    lib: { entry: "src/index.ts", formats: ["es"], fileName: "index" },
    rollupOptions: {
      external: [
        "react",
        "react/jsx-runtime",
        "react-dom",
        "@openuidev/react-lang",
        "zod",
      ],
    },
  },
  worker: { format: "es" },
});
