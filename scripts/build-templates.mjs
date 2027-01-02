import { execFileSync } from "node:child_process";
import {
  access,
  cp,
  copyFile,
  mkdir,
  readdir,
  rename,
  readFile,
  writeFile,
  rm,
} from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { basename, join } from "node:path";
const directory = fileURLToPath(new URL("../templates/", import.meta.url));
const version =
  process.argv[2] ??
  JSON.parse(
    await readFile(join(directory, "../packages/client/package.json"), "utf8"),
  ).version;
// Registry templates must use a host that resolves bundle-relative assets.
if (process.argv[2] && /^4[.]0[.]0-rc[.](?:[0-9]|1[0-3])$/.test(version))
  throw Error(
    "Release the bundle-relative asset host before publishing templates",
  );
await rm(join(directory, "dist"), { recursive: true, force: true });
for (const name of [
  "platform",
  "starter",
  "starter-client",
  "custom-wit",
  "game",
]) {
  const example =
    name === "starter-client"
      ? "starter-component"
      : name === "game"
        ? "bevy"
        : name;
  const source = fileURLToPath(
    new URL(`../examples/${example}/`, import.meta.url),
  );
  await cp(source, join(directory, "dist", name), {
    recursive: true,
    filter: (file) =>
      !/\.test\.[cm]?[jt]sx?$/.test(file) &&
      (![
        "node_modules",
        "dist",
        "generated",
        "target",
        "client",
        "scripts",
        ".turbo",
      ].includes(basename(file)) ||
        file.endsWith("src/client")),
  });
  const instructions = ["game", "platform"].includes(name)
    ? join(source, "AGENTS.md")
    : join(directory, "src/AGENTS.md");
  const guide = await readFile(join(directory, "src/guide.md"), "utf8");
  const specific = (await readFile(instructions, "utf8")).replaceAll(
    "src/view.openui",
    name === "starter" ? "src/settings.openui" : "src/view.openui",
  );
  await writeFile(
    join(directory, "dist", name, "AGENTS.md"),
    name === "platform" ? specific : specific + "\n" + guide.split("## Start with")[0],
  );
  const manifestPath = join(directory, "dist", name, "package.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  delete manifest.scripts["test:assets"];
  for (const section of ["dependencies", "devDependencies"])
    for (const pkg of Object.keys(manifest[section] ?? {}))
      if (pkg.startsWith("@druid-ui/")) manifest[section][pkg] = version;
  if (name === "game") {
    manifest.devDependencies.playwright = JSON.parse(
      await readFile(join(directory, "../package.json"), "utf8"),
    ).devDependencies.playwright;
    // Local previews must run against the same revision as the Rust adapter.
    // The registry publisher passes an explicit, released SDK version.
    if (!process.argv[2]) {
      for (const name of ["client", "host"]) {
        const host = join(directory, "../packages", name);
        await access(join(host, "dist/index.js"));
        const sdk = join(directory, "dist/game/sdk");
        await mkdir(sdk, { recursive: true });
        const args = [
          "pack",
          "--ignore-scripts",
          "--silent",
          "--pack-destination",
          sdk,
        ];
        const archive = execFileSync(
          process.env.npm_execpath ? process.execPath : "npm",
          process.env.npm_execpath ? [process.env.npm_execpath, ...args] : args,
          { cwd: host, encoding: "utf8" },
        ).trim();
        manifest.dependencies["@druid-ui/" + name] = "file:sdk/" + archive;
      }
    }
  }
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
  await cp(
    join(directory, "reference"),
    join(directory, "dist", name, "reference"),
    { recursive: true },
  );
  const client = fileURLToPath(new URL("../packages/client/", import.meta.url));
  if (name === "game") {
    const game = join(directory, "dist", name);
    await copyFile(
      join(directory, "src/game-readme.md"),
      join(game, "README.md"),
    );
    const sdk = join(game, "sdk");
    for (const pkg of ["bevy-druid", "bevy-druid-editor"]) {
      await cp(join(client, "..", pkg), join(sdk, pkg), {
        recursive: true,
        filter: (file) =>
          !["target", "node_modules", "test-link.mjs"].includes(basename(file)),
      });
    }
    await cp(join(client, "wit"), join(sdk, "client/wit"), { recursive: true });
    for (const [file, from, to] of [
      [
        "sdk/bevy-druid/src/backend/README.md",
        "../../../../examples/bevy/build.sh",
        "../../../../build.sh",
      ],
      ["game/Cargo.toml", "../../../packages/", "../sdk/"],
      ["build.sh", "../../packages/", "./sdk/"],
    ]) {
      const path = join(game, file);
      await writeFile(
        path,
        (await readFile(path, "utf8")).replaceAll(from, to),
      );
    }
    continue;
  }
  await copyFile(
    join(client, "build-rust.sh"),
    join(directory, "dist", name, "build.sh"),
  );
  const deps = join(directory, "dist", name, "deps");
  await mkdir(join(deps, "openui"), { recursive: true });
  for (const file of await readdir(join(client, "wit"))) {
    if (file.endsWith(".wit"))
      await copyFile(join(client, "wit", file), join(deps, "openui", file));
  }
  await cp(join(client, "wit/deps"), deps, { recursive: true });
}

// Keep npm, editor and MCP metadata outside the strict Scroll package.
for (const name of ["starter", "game"]) {
  const root = join(directory, "dist", name);
  const app = join(root, "scroll/data/app");
  await copyFile(join(directory, "src", name + ".md"), join(root, "DOCUMENTATION.md"));
  const files = await readdir(root);
  await mkdir(app, { recursive: true });
  for (const file of files) await rename(join(root, file), join(app, file));
  const game = name === "game";
  const sources = files
    .filter((file) => !["game", "guest", "reference"].includes(file))
    .concat(
      ["src", "Cargo.toml", "Cargo.lock"].map(
        (file) => (game ? "game/" : "guest/") + file,
      ),
    );
  const chunks = sources.map((file, i) => ({ name: "file-" + i, path: file }));
  const build = [
    "rustup target add wasm32-unknown-unknown",
    "cargo install --locked wasm-tools --version 1.262.0",
    ...(game
      ? ["apt-get update", "apt-get install -y nodejs", "bash build.sh"]
      : ["sh build.sh guest/Cargo.toml dist --document=src/settings.openui"]),
  ].join(" && ");
  const manifest = {
    name,
    desc: "Druid " + name,
    version: "1.0.0",
    app_version: "1.0.0",
    volumes: { app: { size: game ? "12Gi" : "2Gi", chunks } },
    commands: {
      build_ui: {
        run: "always",
        procedures: [
          {
            image: "rust:1-bookworm",
            mounts: [{ volume: "app", path: "/app" }],
            working_dir: "/app",
            command: ["bash", "-ec", build],
          },
        ],
      },
    },
    ui: {
      volume: "app",
      buildcommand: "build_ui",
      wasm: game ? "game/target/public/game.wasm" : "dist/app.wasm",
      assets: [
        "DOCUMENTATION.md",
        ...(game ? ["game/target/public/hud.ttf", "game/target/public/FiraMono-LICENSE"] : []),
      ],
    },
  };
  await writeFile(
    join(root, "scroll/scroll.yaml"),
    JSON.stringify(manifest, null, 2) + "\n",
  );
  const scripts = Object.fromEntries(
    ["dev", "build", "preview", ...(game ? ["game", "verify"] : [])].map(
      (key) => [key, "npm run " + key + " --workspace scroll/data/app --"],
    ),
  );
  await writeFile(
    join(root, "package.json"),
    JSON.stringify(
      {
        name: "druid-project",
        private: true,
        workspaces: ["scroll/data/app"],
        scripts,
      },
      null,
      2,
    ) + "\n",
  );
  await writeFile(
    join(root, "AGENTS.md"),
    `# Druid project

Run npm commands here. Edit the project under scroll/data/app and read its AGENTS.md.
Keep ui.buildcommand and the explicit source chunks in scroll/scroll.yaml current.
Verify the packaged files with druid validate --strict ./scroll. Exclude secrets, dependencies and build output.
After approval, use druid push <private-repository:tag> ./scroll followed by druid publish <private-repository:tag> --app <app-id>.
Direct WASM uploads lose the Scroll association. Share the reviewed source only on explicit request.
When modifying an existing App, resolve show_app first and fork another creator's shared Scroll before editing.
`,
  );
}
