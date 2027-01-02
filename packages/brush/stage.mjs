// Usage: node stage.mjs COMPONENT OUTPUT_DIRECTORY
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const [, , source, out] = process.argv;
if (!source || !out) throw Error("Expected COMPONENT OUTPUT_DIRECTORY");
const bytes = readFileSync(source);
if (bytes.length > 2 * 1024 * 1024) throw Error("Brush exceeds 2 MiB");
execFileSync("wasm-tools", ["validate", "--features", "all"], { input: bytes });
const wit = execFileSync("wasm-tools", ["component", "wit"], {
  input: bytes,
  encoding: "utf8",
});
if (!wit.includes("export druid:world-brush/provider@0.1.0;"))
  throw Error("Expected a brush provider");
mkdirSync(out);
writeFileSync(join(out, "brush.wasm"), bytes, { flag: "wx" });
writeFileSync(
  join(out, "scroll.yaml"),
  "ui:\n  wasm: brush.wasm\n  assets: []\n",
  { flag: "wx" },
);
console.log(createHash("sha256").update(bytes).digest("hex"));
