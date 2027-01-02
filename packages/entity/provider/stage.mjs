import { blob, catalog } from "../src/registry.mjs";
import { mkdirSync, writeFileSync, copyFileSync } from "node:fs";
const pin = catalog().find(
  (id) => JSON.parse(blob(id)).id === "industry.fuel-drum",
);
if (!pin) throw Error("Build the reference entity first");
const manifest = blob(pin);
const { client, server } = JSON.parse(manifest);
mkdirSync("target/app", { recursive: true });
copyFileSync("target/entity.wasm", "target/app/entity.wasm");
writeFileSync("target/app/entity.json", manifest);
for (const [name, digest] of Object.entries({ server, client })) {
  writeFileSync("target/app/" + name + ".wasm", blob(digest));
}
writeFileSync(
  "target/app/scroll.yaml",
  "ui:\n  wasm: entity.wasm\n  assets: [entity.json, server.wasm, client.wasm]\n",
);
