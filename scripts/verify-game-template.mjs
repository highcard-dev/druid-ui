import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const root = "templates/dist/game/scroll/data/app";
const read = (file) => readFileSync(join(root, file), "utf8");
const manifest = JSON.parse(read("package.json"));
assert.ok(manifest.devDependencies.playwright);
const host = manifest.dependencies["@druid-ui/host"];
if (host.startsWith("file:"))
  assert.ok(statSync(join(root, host.slice(5))).size);
assert.match(read("game/Cargo.toml"), /^bevy = /m);
for (const file of ["game/Cargo.toml", "build.sh"]) {
  assert.doesNotMatch(read(file), /\.\.\/\.\.\/packages\//);
}
for (const file of [
  "game/Cargo.lock",
  "game/src/lib.rs",
  "verify.mjs",
  "sdk/bevy-druid/guest.wit",
  "sdk/bevy-druid/link.mjs",
  "sdk/bevy-druid/backend.wit",
  "sdk/client/wit/host.wit",
])
  assert.ok(read(file).length, file);
assert.match(read("AGENTS.md"), /Bevy/);
assert.match(read("AGENTS.md"), /--template game/);
console.log("PASS Bevy game template");

for (const name of ["starter", "game"]) {
  const scroll = "templates/dist/" + name + "/scroll";
  const config = JSON.parse(readFileSync(join(scroll, "scroll.yaml"), "utf8"));
  assert.ok(config.ui.assets.includes("DOCUMENTATION.md"));
  assert.ok(config.volumes.app.chunks.some((c) => c.path === "DOCUMENTATION.md"));
  assert.ok(statSync(join(scroll, "data/app/DOCUMENTATION.md")).size);
}
