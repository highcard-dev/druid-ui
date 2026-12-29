import assert from "node:assert/strict";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  writeFile,
  readdir,
  rm,
} from "node:fs/promises";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";

const root = process.cwd();
await mkdir(resolve(".verification"), { recursive: true });
const work = await mkdtemp(resolve(".verification/packages-"));
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
function run(command, args, cwd = root) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  assert.equal(
    result.status,
    0,
    `${command} ${args.join(" ")}\n${result.stdout}\n${result.stderr}`,
  );
  return result.stdout;
}
const packed = new Map();
for (const name of ["client", "platform", "host", "build"]) {
  const [metadata] = JSON.parse(
    run(
      npm,
      ["pack", "--json", "--ignore-scripts", "--pack-destination", work],
      resolve("packages", name),
    ),
  );
  const files = metadata.files.map((file) => file.path);
  assert.ok(
    files.some((file) =>
      file.startsWith(name === "platform" ? "wit/" : "dist/"),
    ),
  );
  if (name === "platform") {
    assert.ok(files.includes("wit/platform.wit"));
    assert.ok(files.includes("api.d.ts"));
    assert.ok(!files.some((file) => /internal/i.test(file)));
  }
  if (name === "client") {
    assert.ok(files.includes("wit/canvas-client.wit"));
    assert.ok(files.includes("wit/viewport.wit"));
    assert.ok(files.includes("generated/bindings.d.ts"));
    assert.ok(files.includes("wit/scroll.wit"));
    assert.ok(files.includes("wit/gpu-surface.wit"));
    assert.ok(files.includes("wit/deps/webgpu/webgpu.wit"));
    assert.ok(files.includes("generated/interfaces/wasi-webgpu-webgpu.d.ts"));
    assert.ok(files.includes("wit/game.wit"));
    assert.ok(files.includes("wit/clipboard.wit"));
    assert.ok(files.includes("wit/deps/keyvalue/store.wit"));
    assert.ok(files.includes("dist/game.js"));
    assert.ok(files.includes("dist/canvas.js"));
    assert.ok(files.includes("wit/client.wit"));
    assert.ok(files.includes("dist/format.js"));
    assert.ok(files.includes("dist/format.d.ts"));
  }
  if (name === "host") {
    assert.ok(
      files.some(
        (file) => file.includes("transpile.worker") && file.endsWith(".js"),
      ),
    );
    assert.ok(
      files.some(
        (file) => file.includes("execution.worker") && file.endsWith(".js"),
      ),
    );
    assert.ok(files.includes("dist/index.d.ts"));
  }
  assert.ok(
    !files.some(
      (file) => file.includes("node_modules/") || file.endsWith(".test.tsx"),
    ),
  );
  packed.set(metadata.name, join(work, metadata.filename));
}

for (const template of [
  "platform",
  "starter",
  "starter-client",
  "custom-wit",
  "game",
]) {
  const directory = join(work, template);
  await cp(
    join(
      root,
      "templates/dist",
      template,
      ["starter", "game"].includes(template) ? "scroll/data/app" : ".",
    ),
    directory,
    {
      recursive: true,
    },
  );
  const files = await readdir(directory, { recursive: true });
  const game = template === "game";
  for (const file of game
    ? [
        "game/Cargo.toml",
        "game/Cargo.lock",
        "game/src/lib.rs",
        "sdk/client/wit/client.wit",
        "sdk/bevy-druid/guest.wit",
      ]
    : [
        "world.wit",
        "deps/openui/client.wit",
        "guest/Cargo.toml",
        "guest/Cargo.lock",
        "guest/src/lib.rs",
      ])
    assert.ok(files.includes(file), file);
  assert.ok(
    !files.some(
      (file) =>
        file.startsWith("guest/target/") ||
        file.startsWith("game/target/") ||
        file === "src/client/index.ts",
    ),
  );
  const manifestFile = join(directory, "package.json");
  const manifest = JSON.parse(await readFile(manifestFile, "utf8"));
  for (const section of ["dependencies", "devDependencies"])
    for (const dependency of Object.keys(manifest[section] ?? {})) {
      if (packed.has(dependency))
        manifest[section][dependency] = `file:${packed.get(dependency)}`;
    }
  await writeFile(manifestFile, JSON.stringify(manifest, null, 2));
  run(
    npm,
    ["install", "--ignore-scripts", "--no-audit", "--no-fund"],
    directory,
  );
  run(npm, ["run", "build"], directory);
  const instructions = await readFile(join(directory, "AGENTS.md"), "utf8");
  if (game) {
    const site = await readdir(join(directory, "game/target/site"));
    for (const file of ["index.html", "game.wasm", "FiraMono-LICENSE"])
      assert.ok(site.includes(file), file);
    assert.ok(site.some((file) => file.endsWith(".ttf")));
    assert.match(instructions, /Bevy/);
  } else {
    assert.ok((await readdir(join(directory, "dist"))).length > 0);
    assert.ok(instructions.includes("DRUID_WIT_PATH"));
    assert.ok(instructions.includes("Prefer Rust"));
  }
  console.log(`PASS packed/scaffolded ${template}`);
  // Keep source fixtures for inspection without retaining three dependency trees.
  await rm(join(directory, "node_modules"), { recursive: true, force: true });
}
const defaultDirectory = join(work, "starter");
assert.ok(
  (await readFile(join(defaultDirectory, "guest/src/lib.rs"), "utf8")).includes(
    "SettingsClient",
  ),
);
assert.ok(
  (await readFile(join(defaultDirectory, "vite.config.ts"), "utf8")).includes(
    'language: "rust"',
  ),
);
console.log("PASS default template prefers Rust");
console.log(`Packed-package fixtures retained in ${work}`);
