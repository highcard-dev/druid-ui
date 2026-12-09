import { resolveGuestWit } from "./wit";
import { readdir } from "node:fs/promises";
import {
  basename,
  dirname,
  extname,
  join,
  relative,
  resolve,
  sep,
  isAbsolute,
} from "node:path";
import type { BuildOptions } from "./types";

type Language = NonNullable<BuildOptions["language"]>;
export const languages = ["typescript", "rust", "c", "zig"] as const;
const extensions: Record<Language, readonly string[]> = {
  typescript: [".ts", ".js"],
  rust: [".rs", ".toml", ".lock"],
  c: [".c", ".h"],
  zig: [".zig", ".c", ".h"],
};
export const ignoredDirectories = [
  "target",
  "node_modules",
  ".git",
  ".zig-cache",
  "zig-cache",
  "zig-out",
  ".druid-cache",
];
export const ignoredGlobs = [
  ...ignoredDirectories.map((name) => `**/${name}/**`),
  "**/.build-*/**",
  "**/.wit-*/**",
];

function within(file: string, directory: string): boolean {
  const path = relative(directory, file);
  return (
    path === "" ||
    (path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path))
  );
}

export function ignoredBuildPath(file: string, options: BuildOptions): boolean {
  const absolute = resolve(file);
  if (
    absolute
      .split(sep)
      .some(
        (part) =>
          ignoredDirectories.includes(part) || /^\.(build|wit)-/.test(part),
      )
  )
    return true;
  const output = resolve(options.outDir ?? "dist");
  // Do not suppress guest sources when users deliberately build beside them.
  if (!within(resolve(options.entry), output) && within(absolute, output))
    return true;
  const name = options.name ?? basename(options.entry).replace(/\.[^.]+$/, "");
  return absolute === join(output, `${name}.wasm`);
}

export function buildInput(
  file: string,
  options: BuildOptions,
  dependencies: ReadonlySet<string>,
  watchDirectories: readonly string[] = [],
): boolean {
  const absolute = resolve(file);
  if (dependencies.has(absolute)) return true;
  if (ignoredBuildPath(absolute, options)) return false;
  if (extname(absolute) === ".wit") {
    const directory = dirname(resolveGuestWit(options.wit));
    return (
      dirname(absolute) === directory ||
      within(absolute, join(directory, "deps"))
    );
  }
  if (
    absolute === resolve(options.entry) ||
    (options.document && absolute === resolve(options.document))
  )
    return true;
  return (
    [dirname(resolve(options.entry)), ...watchDirectories].some((directory) =>
      within(absolute, resolve(directory)),
    ) &&
    extensions[options.language ?? "typescript"].includes(extname(absolute))
  );
}

export async function projectSources(
  directory: string,
  options: BuildOptions & { language: Language },
): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    if (ignoredBuildPath(file, options)) continue;
    if (entry.isDirectory())
      files.push(...(await projectSources(file, options)));
    else if (
      entry.isFile() &&
      extensions[options.language].includes(extname(file))
    )
      files.push(resolve(file));
  }
  return files;
}
