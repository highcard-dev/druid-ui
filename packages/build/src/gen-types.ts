import { generateGuestTypes } from "@bytecodealliance/jco-transpile";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type { BuildOptions } from "./types";
import { withWit } from "./wit";

export async function genTypes(
  options: Pick<BuildOptions, "outDir" | "wit"> = {},
): Promise<void> {
  await withWit(options, (wit) =>
    writeGuestTypes(wit, resolve(options.outDir ?? "dist")),
  );
}

export async function writeGuestTypes(wit: string, outDir: string) {
  const files = await generateGuestTypes(wit, { name: "world" });
  for (const [name, content] of Object.entries(files)) {
    const output = resolve(outDir, name);
    await mkdir(dirname(output), { recursive: true });
    await writeFile(output, content);
  }
}
