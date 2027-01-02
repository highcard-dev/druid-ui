import { transpile } from "@bytecodealliance/jco-transpile";
import { writeFileSync } from "node:fs";
const [name, api] = process.argv.slice(2);
const { files } = await transpile("target/" + name + ".wasm", {
  name,
  instantiation: "sync",
  base64Cutoff: 0,
});
const wasm = Object.entries(files).filter(([k]) => k.endsWith(".wasm"));
const embedded = Object.fromEntries(
  wasm.map(([k, v]) => [k, Buffer.from(v).toString("base64")]),
);
writeFileSync(
  "target/" + name + ".mjs",
  Buffer.from(files[name + ".js"]).toString() +
    "\nconst cores = new Map(Object.entries(" +
    JSON.stringify(embedded) +
    ").map(([name,b64])=>[name,new WebAssembly.Module(Uint8Array.from(atob(b64),c=>c.charCodeAt(0)))]));\nexport const session=(imports={})=>instantiate(name=>cores.get(name),imports)." +
    api +
    ";\n",
);
