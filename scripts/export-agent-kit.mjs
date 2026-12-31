// Run after npm run build:templates. The monorepo consumes the packed SDK snapshot.
import { readFile, readdir, writeFile, cp } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../templates/", import.meta.url));
const target = resolve(process.argv[2]);
// Update the renderer contract independently of a platform SDK release.
if (process.argv[3] === "--components-only") {
  const snapshot = join(target, "apps/services/core/src/mcp/agent-kit.json");
  const kit = JSON.parse(await readFile(snapshot, "utf8"));
  const components = await readFile(
    join(root, "reference/components.md"),
    "utf8",
  );
  const hosted = join(target, "apps/frontends/spa-app/public");
  kit.guide = await readFile(join(hosted, "llm.txt"), "utf8");
  kit.files["AGENTS.md"] = await readFile(
    join(root, "../examples/platform/AGENTS.md"),
    "utf8",
  );
  for (const name of await readdir(join(root, "reference/examples"))) {
    const path = "reference/examples/" + name;
    kit.files[path] = await readFile(join(root, path), "utf8");
  }
  kit.files["reference/components.md"] = components;
  await cp(join(root, "reference/examples"), join(hosted, "llm/examples"), {
    recursive: true,
  });
  await writeFile(
    join(target, "apps/frontends/spa-app/public/llm/components.md"),
    components,
  );
  await writeFile(snapshot, JSON.stringify(kit, null, 2) + "\n");
  process.exit(0);
}
const guide = await readFile(join(root, "src/guide.md"), "utf8");
const { version } = JSON.parse(
  await readFile(join(root, "../packages/client/package.json"), "utf8"),
);
const template = join(root, "dist/platform");
const files = {};
for (const path of (
  await readdir(template, { recursive: true, withFileTypes: true })
)
  .filter((e) => e.isFile())
  .map((e) => join(e.parentPath, e.name).slice(template.length + 1))
  .sort()) {
  files[path] = await readFile(join(template, path), "utf8");
}
const publicDir = join(target, "apps/frontends/spa-app/public");
await writeFile(join(publicDir, "llm.txt"), guide);
await cp(
  join(template, "reference/examples"),
  join(publicDir, "llm/examples"),
  { recursive: true },
);
for (const name of ["components", "browser-apis"]) {
  await writeFile(
    join(publicDir, "llm", name + ".md"),
    files["reference/" + name + ".md"],
  );
}
await writeFile(
  join(publicDir, "llm/games.md"),
  await readFile(join(root, "src/games.md"), "utf8"),
);
await writeFile(
  join(target, "apps/services/core/src/mcp/agent-kit.json"),
  JSON.stringify({ version, guide, files }, null, 2) + "\n",
);
