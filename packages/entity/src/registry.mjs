import fs from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { connect } from "./host.mjs";
export const root =
  process.env.DRUID_ENTITY_ROOT ||
  fileURLToPath(new URL("../registry/", import.meta.url));
export const digest = (bytes) =>
  createHash("sha256").update(bytes).digest("hex");
export function blob(pin) {
  if (typeof pin !== "string" || !/^[a-f0-9]{64}$/.test(pin))
    throw Error("Invalid content pin");
  const name = path.join(root, pin);
  if (!fs.existsSync(name)) throw Error("Missing content " + pin);
  const bytes = fs.readFileSync(name);
  if (digest(bytes) !== pin) throw Error("Content integrity failure " + pin);
  return bytes;
}
export function store(bytes) {
  const pin = digest(bytes);
  fs.mkdirSync(root, { recursive: true });
  try {
    fs.writeFileSync(path.join(root, pin), bytes, { flag: "wx" });
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
    blob(pin);
  }
  return pin;
}
export function catalog() {
  const file = path.join(root, "catalog.json");
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : [];
}
export function resolve(pin, capabilities) {
  if (!catalog().includes(pin)) throw Error("Unknown entity revision " + pin);
  const item = JSON.parse(blob(pin));
  if (item.world !== "druid:entity/entity-behavior@0.1.0")
    throw Error("Unsupported world");
  for (const name of item.requires)
    if (!capabilities.includes(name)) throw Error("Missing capability " + name);
  return { ...item, pin };
}
// Local publisher accepts trusted workspace builds only. No remote write endpoint.
export async function publish(meta, server, client) {
  if (
    meta.world !== "druid:entity/entity-behavior@0.1.0" ||
    !Array.isArray(meta.requires) ||
    !meta.requires.every((s) => typeof s === "string") ||
    !meta.fields ||
    !meta.name ||
    !meta.id
  )
    throw Error("Invalid entity metadata");
  if (server) {
    const vm = await connect(server);
    vm.close();
  }
  if (client) {
    if (client.length > 4194304) throw Error("Client too large");
    await connect(client, true);
    const mod = await WebAssembly.compile(client);
    if (WebAssembly.Module.imports(mod).length)
      throw Error("Client imports forbidden");
  }
  const revision = store(
    JSON.stringify({
      ...meta,
      server: server ? store(server) : null,
      client: client ? store(client) : null,
    }),
  );
  const index = [revision, ...catalog().filter((p) => p !== revision)];
  const tmp = path.join(root, ".catalog-" + process.pid);
  fs.writeFileSync(tmp, JSON.stringify(index));
  fs.renameSync(tmp, path.join(root, "catalog.json"));
  return revision;
}
