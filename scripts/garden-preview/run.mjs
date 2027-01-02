// Local, disposable integration environment. No live accounts or network saves.
import { build, preview } from "vite";
import { createHash } from "node:crypto";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const [game, studio] = process.argv.slice(2);
if (!game || !studio)
  throw Error("Pass game.wasm and studio.wasm as arguments");
const hash = createHash("sha256")
  .update(await readFile(game))
  .digest("hex");
const outDir = await mkdtemp(join(tmpdir(), "garden-preview-"));
const config = {
  root: fileURLToPath(new URL(".", import.meta.url)),
  configFile: false,
  publicDir: false,
  define: { __GARDEN_SHA256__: JSON.stringify(hash) },
  build: { outDir, emptyOutDir: false },
  preview: {
    host: "127.0.0.1",
    port: 4173,
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    },
  },
};
try {
  await build(config);
  await copyFile(game, join(outDir, "garden.wasm"));
  await copyFile(studio, join(outDir, "studio.wasm"));
  const server = await preview(config);
  server.printUrls();
  await new Promise((resolve) => {
    process.once("SIGINT", resolve);
    process.once("SIGTERM", resolve);
  });
  await server.close();
} finally {
  await rm(outDir, { recursive: true, force: true });
}
