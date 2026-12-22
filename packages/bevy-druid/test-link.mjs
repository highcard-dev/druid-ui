import { parse } from "@bytecodealliance/jco-transpile/wasm-tools";
import { spawnSync } from "node:child_process";
import { writeFileSync, readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const dir = mkdtempSync(join(tmpdir(), "bevy-link-"));
const raw = join(dir, "input.wasm"),
  out = join(dir, "output.wasm");
async function link(imports) {
  writeFileSync(
    raw,
    await parse(`(module
 ${imports}
 (func (export "druid_forbidden") (param i32) local.get 0 call $report)
 (func (export "ok") (result i32) i32.const 42)
 (func (export "blocked") call $js)
)`),
  );
  return spawnSync(
    process.execPath,
    [fileURLToPath(new URL("./link.mjs", import.meta.url)), raw, out],
    { encoding: "utf8" },
  );
}
try {
  const host = '(import "platform" "report" (func $report (param i32)))';
  const js =
    '(import "__wbindgen_placeholder__" "__wbindgen_describe" (func $js))';
  const result = await link(host + js);
  assert.equal(result.status, 0, result.stderr);
  const calls = [];
  const { instance, module } = await WebAssembly.instantiate(
    readFileSync(out),
    { platform: { report: (i) => calls.push(i) } },
  );
  assert.deepEqual(
    WebAssembly.Module.imports(module).map((i) => i.name),
    ["report"],
  );
  assert.equal(instance.exports.ok(), 42);
  assert.throws(() => instance.exports.blocked(), WebAssembly.RuntimeError);
  assert.deepEqual(calls, [0]);
  assert.match((await link(js + host)).stderr, /Non-terminal browser imports/);
  assert.match(
    (await link(host + js.replace("__wbindgen_describe", "unreviewed"))).stderr,
    /Unreviewed browser dependency/,
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
