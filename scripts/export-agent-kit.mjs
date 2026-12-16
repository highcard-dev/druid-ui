// Run after npm run build:templates. The monorepo consumes the packed SDK snapshot.
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(
  new URL("../templates/", import.meta.url),
);
const target = resolve(process.argv[2]);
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
await writeFile(join(target, "apps/frontends/spa-app/public/llm.txt"), guide);
await writeFile(
  join(target, "apps/services/core/src/mcp/agent-kit.json"),
  JSON.stringify({ version, guide, files }, null, 2) + "\n",
);
