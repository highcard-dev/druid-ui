import { readFile, writeFile, readdir, cp } from "node:fs/promises";
import { join, dirname } from "node:path";
const target = "templates/reference";
if (process.argv[2]) {
  const catalog = await readFile(process.argv[2], "utf8");
  if (!catalog.includes("Public App uses shared sections"))
    throw Error("Missing public component index");
  for (const host of ["Layout", "Private dashboard", "Deployment-linked App"])
    if (!catalog.includes("## " + host))
      throw Error("Incomplete platform catalog");
  await writeFile(join(target, "components.md"), catalog);
  await cp(
    join(dirname(process.argv[2]), "examples"),
    join(target, "examples"),
    { recursive: true },
  );
  if (process.argv.includes("--components-only")) process.exit(0);
}
const root = "packages/client/wit";
const files = (await readdir(root))
  .filter((name) => name.endsWith(".wit"))
  .sort();
files.push(
  "deps/druid-browser/websocket.wit",
  "deps/druid-browser/bluetooth.wit",
);
let output =
  "# Browser interfaces\n\nThese definitions describe the guest ABI. Import only interfaces implemented by your target host. WebSocket and Bluetooth require the platform bridge or a custom host. Check hardware and permissions at runtime.\n";
for (const file of files) {
  const wit = await readFile(join(root, file), "utf8");
  output += "\n## " + file + "\n\n```wit\n" + wit.trim() + "\n```\n";
}
await writeFile(join(target, "browser-apis.md"), output);
