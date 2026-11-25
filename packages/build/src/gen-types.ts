import { generateGuestTypes } from "@bytecodealliance/jco-transpile";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type { BuildOptions } from "./types";
import { withWit } from "./wit";

export async function genTypes(
  options: Pick<BuildOptions, "outDir" | "witFiles" | "worldName"> = {},
): Promise<void> {
  await withWit(options, async (wit) => {
    const files = await generateGuestTypes(wit, {
      worldName: options.worldName ?? "openui-client",
    });
    for (const [name, content] of Object.entries(files)) {
      const output = resolve(options.outDir ?? "dist", name);
      await mkdir(dirname(output), { recursive: true });
      await writeFile(output, content);
    }
  });
}
