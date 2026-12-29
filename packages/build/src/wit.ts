import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, join, resolve } from "node:path";
import type { BuildOptions } from "./types";

export function resolveGuestWit(wit?: string, root = process.cwd()): string {
  return resolve(root, wit ?? "world.wit");
}

export async function withWit<T>(
  options: Pick<BuildOptions, "outDir" | "wit">,
  action: (wit: string) => Promise<T>,
): Promise<{ value: T; dependencies: string[] }> {
  const guest = resolveGuestWit(options.wit);
  const output = resolve(options.outDir ?? "dist");
  await mkdir(output, { recursive: true });
  const staging = await mkdtemp(join(output, ".wit-"));
  const inputs = new Map<string, string>();
  const dependencies = new Set<string>();

  async function stage(file: string, destination: string) {
    dependencies.add(file);
    const previous = inputs.get(destination);
    if (previous) {
      if (!(await readFile(previous)).equals(await readFile(file)))
        throw new Error(`Conflicting WIT definitions: ${previous} and ${file}`);
      return;
    }
    inputs.set(destination, file);
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(file, destination);
  }

  async function stageDeps(directory: string) {
    const entries = await readdir(directory, {
      recursive: true,
      withFileTypes: true,
    }).catch((error) => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".wit")) continue;
      const file = join(entry.parentPath, entry.name);
      await stage(
        file,
        join(staging, "deps", file.slice(directory.length + 1)),
      );
    }
  }

  try {
    await stage(guest, join(staging, basename(guest)));
    for (const sibling of await readdir(dirname(guest), {
      withFileTypes: true,
    })) {
      if (
        sibling.isFile() &&
        sibling.name.endsWith(".wit") &&
        sibling.name !== basename(guest)
      )
        await stage(
          join(dirname(guest), sibling.name),
          join(staging, sibling.name),
        );
    }
    await stageDeps(join(dirname(guest), "deps"));
    const require = createRequire(guest);
    const client = dirname(require.resolve("@druid-ui/client/wit"));
    for (const name of await readdir(client)) {
      if (name.endsWith(".wit"))
        await stage(join(client, name), join(staging, "deps/openui", name));
    }
    await stageDeps(join(client, "deps"));
    let platform: string | undefined;
    try {
      platform = require.resolve("@druid-ui/platform/wit");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "MODULE_NOT_FOUND")
        throw error;
    }
    if (platform) {
      await stage(platform, join(staging, "deps/platform/platform.wit"));
      await stage(
        require.resolve("@druid-ui/platform/social.wit"),
        join(staging, "deps/account/social.wit"),
      );
    }
    return { value: await action(staging), dependencies: [...dependencies] };
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
