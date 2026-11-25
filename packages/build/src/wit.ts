import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  writeFile,
  rm,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, join, resolve } from "node:path";
import type { BuildOptions } from "./types";

const require = createRequire(import.meta.url);

export async function withWit<T>(
  options: Pick<BuildOptions, "outDir" | "witFiles" | "worldName">,
  action: (wit: string) => Promise<T>,
): Promise<{ value: T; dependencies: string[] }> {
  const output = resolve(options.outDir ?? "dist");
  await mkdir(output, { recursive: true });
  const staging = await mkdtemp(join(output, ".wit-"));
  try {
    const base = dirname(require.resolve("@druid-ui/client/wit"));
    const entries = await readdir(base, {
      recursive: true,
      withFileTypes: true,
    });
    const dependencies = [
      ...entries
        .filter((entry) => entry.isFile() && entry.name.endsWith(".wit"))
        .map((entry) => join(entry.parentPath, entry.name)),
      ...(options.witFiles ?? []).map((file) => resolve(file)),
    ];
    const inputs = await Promise.all(
      dependencies.map(async (file) => {
        const bytes = await readFile(file);
        const source = bytes.toString("utf8");
        const pkg = source.match(/\bpackage\s+([^;\s]+)\s*;/)?.[1];
        if (!pkg) throw new Error(`Missing WIT package declaration: ${file}`);
        return { file, source, bytes, pkg };
      }),
    );
    const selectedWorld = options.worldName ?? "openui-client";
    const world = selectedWorld.split("/").pop()!.split("@")[0]!;
    const worldPattern = new RegExp(
      `\\bworld\\s+${world.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{`,
    );
    const candidates = inputs.filter(({ source, pkg }) => {
      if (!worldPattern.test(source)) return false;
      const [packageName, version] = pkg.split("@");
      const qualified = `${packageName}/${world}`;
      return (
        selectedWorld === world ||
        selectedWorld === qualified ||
        (version !== undefined && selectedWorld === `${qualified}@${version}`)
      );
    });
    if (candidates.length !== 1)
      throw new Error(`WIT world must resolve unambiguously: ${selectedWorld}`);
    const rootPackage = candidates[0]!.pkg;
    const names = new Set<string>();
    for (const input of inputs) {
      const relative =
        input.pkg === rootPackage
          ? basename(input.file)
          : join(
              "deps",
              input.pkg.replace(/[^a-zA-Z0-9_.-]/g, "-"),
              basename(input.file),
            );
      if (names.has(relative))
        throw new Error(`WIT filename collision: ${relative}`);
      names.add(relative);
      const destination = join(staging, relative);
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, input.bytes);
    }
    return { value: await action(staging), dependencies };
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
