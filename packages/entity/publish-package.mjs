import { readFileSync as read } from "node:fs";
import { publish } from "./src/registry.mjs";
const [manifest, simulation, presentation] = process.argv.slice(2);
if (!manifest || !simulation || !presentation)
  throw Error("Expected manifest, server component and client core");
const artifact = (path) => (path === "-" ? null : read(path));
const meta = JSON.parse(read(manifest));
console.log(await publish(meta, artifact(simulation), artifact(presentation)));
