import {
  cp,
  copyFile,
  mkdir,
  readdir,
  readFile,
  writeFile,
  rm,
} from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { basename, join } from "node:path";
const directory = fileURLToPath(new URL("../templates/", import.meta.url));
await rm(join(directory, "dist"), { recursive: true, force: true });
const version = process.argv[2] ?? JSON.parse(
  await readFile(join(directory, "../packages/client/package.json"), "utf8"),
).version;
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
        ? "starter-game"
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
    specific + "\n" + guide.split("## Start with")[0],
  );
  const manifestPath = join(directory, "dist", name, "package.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  delete manifest.scripts["test:assets"];
  for (const section of ["dependencies", "devDependencies"])
    for (const pkg of Object.keys(manifest[section] ?? {}))
      if (pkg.startsWith("@druid-ui/")) manifest[section][pkg] = version;
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
  const client = fileURLToPath(new URL("../packages/client/", import.meta.url));
  await copyFile(
    join(client, "build-rust.sh"),
    join(directory, "dist", name, "build.sh"),
  );
  await cp(join(directory, "reference"), join(directory, "dist", name, "reference"), { recursive: true });
  const deps = join(directory, "dist", name, "deps");
  await mkdir(join(deps, "openui"), { recursive: true });
  for (const file of await readdir(join(client, "wit"))) {
    if (file.endsWith(".wit"))
      await copyFile(join(client, "wit", file), join(deps, "openui", file));
  }
  await cp(join(client, "wit/deps"), deps, { recursive: true });
}
