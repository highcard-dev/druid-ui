import { generateGuestTypes } from "@bytecodealliance/jco-transpile";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

for (const worldName of [
  "openui-client",
  "browser-client",
  "scrolling-client",
  "canvas-base",
  "druid-canvas",
  "druid-game",
]) {
  const files = await generateGuestTypes("wit", {
    worldName,
    outDir: "generated",
  });
  for (const [name, bytes] of Object.entries(files)) {
    await mkdir(dirname(name), { recursive: true });
    await writeFile(name, bytes);
  }
}
