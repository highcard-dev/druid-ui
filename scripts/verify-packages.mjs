import assert from "node:assert/strict";
import {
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
for (const name of ["client", "platform", "host", "build", "create-druid-ui"]) {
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
      file.startsWith(name === "create-druid-ui" ? "bin/" : name === "platform" ? "wit/" : "dist/"),
    ),
  );
  if (name === "platform") {
    assert.ok(files.includes("wit/platform.wit"));
    assert.ok(files.includes("api.d.ts"));
    assert.ok(!files.some(file => /internal/i.test(file)));
  }
  if (name === "client") {
    assert.ok(files.includes("wit/canvas-base.wit"));
    assert.ok(files.includes("generated/canvas-base.d.ts"));
    assert.ok(files.includes("wit/scroll.wit"));
    assert.ok(files.includes("generated/scrolling-client.d.ts"));
    assert.ok(files.includes("wit/game.wit"));
    assert.ok(files.includes("wit/deps/keyvalue/store.wit"));
    assert.ok(files.includes("dist/game.js"));
    assert.ok(files.includes("generated/druid-game.d.ts"));
    assert.ok(files.includes("wit/druid-canvas.wit"));
    assert.ok(files.includes("dist/canvas.js"));
    assert.ok(files.includes("generated/druid-canvas.d.ts"));
    assert.ok(files.includes("wit/client.wit"));
    assert.ok(files.includes("dist/format.js"));
    assert.ok(files.includes("dist/format.d.ts"));
    assert.ok(files.includes("generated/openui-client.d.ts"));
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
  if (name === "create-druid-ui") {
    for (const template of [
      "starter",
      "starter-client",
      "custom-wit",
      "game",
    ]) {
      assert.ok(files.includes(`templates/${template}/package.json`));
      for (const file of ["Cargo.toml", "Cargo.lock", "src/lib.rs"])
        assert.ok(
          files.includes(`templates/${template}/guest/${file}`),
          `Missing Rust template source: ${template}/${file}`,
        );
      assert.ok(
        !files.some((file) =>
          file.startsWith(`templates/${template}/guest/target/`),
        ),
      );
      assert.ok(!files.includes(`templates/${template}/src/client/index.ts`));
    }
  }
  assert.ok(
    !files.some(
      (file) => file.includes("node_modules/") || file.endsWith(".test.tsx"),
    ),
  );
  packed.set(metadata.name, join(work, metadata.filename));
}

const unpacked = join(work, "scaffolder");
await mkdir(unpacked);
run("tar", ["-xzf", packed.get("create-druid-ui"), "-C", unpacked]);
const command = join(unpacked, "package/bin/create.js");
for (const template of ["starter", "starter-client", "custom-wit", "game"]) {
  const directory = join(work, template);
  run(process.execPath, [
    command,
    directory,
    "--template",
    template,
    "--no-install",
  ]);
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
  assert.ok((await readdir(join(directory, "dist"))).length > 0);
  assert.ok(
    (await readFile(join(directory, "AGENTS.md"), "utf8")).includes(
      "DRUID_WIT_PATH",
    ),
  );
  assert.ok(
    (await readFile(join(directory, "AGENTS.md"), "utf8")).includes(
      "Prefer Rust",
    ),
  );
  if (template === "game") {
    assert.ok(
      (await readFile(join(directory, "vite.config.ts"), "utf8")).includes(
        'worldName: "druid-game"',
      ),
    );
    assert.ok(
      !(await readdir(join(directory, "src"))).some((file) =>
        file.endsWith(".openui"),
      ),
    );
    assert.ok(
      (await readFile(join(directory, "AGENTS.md"), "utf8")).includes(
        "game-session",
      ),
    );
  }
  console.log(`PASS packed/scaffolded ${template}`);
  // Keep source fixtures for inspection without retaining three dependency trees.
  await rm(join(directory, "node_modules"), { recursive: true, force: true });
}
const existing = spawnSync(
  process.execPath,
  [command, join(work, "starter"), "--no-install"],
  { encoding: "utf8" },
);
assert.notEqual(
  existing.status,
  0,
  "Scaffolder must refuse to overwrite an existing project",
);
const defaultDirectory = join(work, "default-rust");
run(process.execPath, [command, defaultDirectory, "--no-install"]);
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
