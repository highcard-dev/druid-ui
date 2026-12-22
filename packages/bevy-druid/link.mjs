import { readFileSync, writeFileSync } from "node:fs";
// Stock Bevy's wasm32 target still links browser-only code (HTTP, clipboard,
// JS exceptions). Only allow reviewed imports from the locked dependency tree.
// Turn these into traps, preserving the original function index space by
// promoting the *last* N function imports to the *first* N local functions.
// This does not change call sites, tables, signatures or component metadata.
const reviewed = new Set(
  JSON.parse(
    readFileSync(new URL("./browser-symbols.json", import.meta.url), "utf8"),
  ),
);
const data = readFileSync(process.argv[2]);
if (!WebAssembly.validate(data)) throw Error("Invalid input module");
let pos = 8;
const pieces = [data.subarray(0, pos)];
function read() {
  let n = 0,
    s = 0,
    b;
  do {
    b = data[pos++];
    n |= (b & 127) << s;
    s += 7;
  } while (b & 128);
  return n;
}
function bytes(n) {
  return Buffer.from(n < 128 ? [n] : [(n & 127) | 128, ...bytes(n >>> 7)]);
}
function string() {
  const n = read();
  pos += n;
  return data.toString("utf8", pos - n, pos);
}
const disabled = [];
let deny;
function emit(id, content) {
  const block = Buffer.concat(content);
  pieces.push(Buffer.from([id]), bytes(block.length), block);
}
while (pos < data.length) {
  const start = pos,
    id = data[pos++],
    size = read(),
    end = pos + size;
  if (id === 2) {
    const count = read(),
      startImports = pos;
    let stop = end;
    for (let i = 0; i < count; i++) {
      const a = pos,
        mod = string(),
        name = string();
      if (data[pos++] !== 0) throw Error("non-function import");
      const type = read();
      if (
        mod === "__wbindgen_placeholder__" ||
        mod === "__wbindgen_externref_xform__"
      ) {
        if (!reviewed.has(name))
          throw Error("Unreviewed browser dependency " + name);
        if (disabled.length >= 64)
          throw Error("Too many imports for single-byte signed i32");
        stop = Math.min(stop, a);
        disabled.push({ name, type });
      } else if (disabled.length)
        throw Error("Non-terminal browser imports: " + mod + "." + name);
    }
    emit(id, [
      bytes(count - disabled.length),
      data.subarray(startImports, stop),
    ]);
  } else if (id === 3 || id === 10) {
    const count = read();
    emit(id, [
      bytes(count + disabled.length),
      ...disabled.map(({ type }, i) => {
        if (id === 3) return bytes(type);
        if (deny === undefined) throw Error("Missing browser API trap handler");
        // No locals, i32.const index, call druid_forbidden, unreachable, end.
        const body = Buffer.from([0, 65, i, 16, ...bytes(deny), 0, 11]);
        return Buffer.concat([bytes(body.length), body]);
      }),
      data.subarray(pos, end),
    ]);
  } else if (id === 7) {
    const entries = [];
    for (let n = read(); n > 0; n--) {
      const a = pos,
        name = string();
      pos++;
      const index = read();
      if (name === "druid_forbidden") {
        deny = index;
        continue;
      }
      if (
        !/^__(wbindgen_|wbg_|externref_|abort_handler$|instance_terminate$)/.test(
          name,
        )
      )
        entries.push(data.subarray(a, pos));
    }
    emit(id, [bytes(entries.length), ...entries]);
  } else if (
    id !== 0 ||
    !["__wasm_bindgen_unstable", "name"].includes(string())
  )
    pieces.push(data.subarray(start, end));
  pos = end;
}
const linked = Buffer.concat(pieces);
if (!WebAssembly.validate(linked)) throw Error("Invalid linked module");
writeFileSync(process.argv[3], linked);
writeFileSync(
  process.argv[3] + ".traps.json",
  JSON.stringify(
    disabled.map((x) => x.name),
    null,
    2,
  ),
);
