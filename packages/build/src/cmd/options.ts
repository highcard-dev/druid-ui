import type { BuildOptions } from "../index";
import { languages } from "../watch";
export function parseOptions(
  args: string[],
  typesOnly = false,
): BuildOptions & { watch: boolean } {
  const positional: string[] = [];
  let wit: string | undefined;
  let name: string | undefined;
  let document: string | undefined;
  let watch = false;
  let language: BuildOptions["language"];
  for (const arg of args) {
    if (arg === "--watch" || arg === "-w") watch = true;
    else if (arg === "--rust" || arg.startsWith("--language=")) {
      const selected = arg === "--rust" ? "rust" : arg.slice(11);
      if (
        !languages.includes(selected as NonNullable<BuildOptions["language"]>)
      )
        throw new Error(`Unknown language: ${selected}`);
      if (language && language !== selected)
        throw new Error("Conflicting language selections");
      language = selected as NonNullable<BuildOptions["language"]>;
    } else if (arg.startsWith("--wit=")) {
      if (wit || !arg.slice(6)) throw new Error("Specify one guest WIT file");
      wit = arg.slice(6);
    } else if (arg.startsWith("--name=")) name = arg.slice(7);
    else if (arg.startsWith("--document=")) document = arg.slice(11);
    else if (arg.startsWith("-")) throw new Error(`Unknown option: ${arg}`);
    else positional.push(arg);
  }
  if (!typesOnly && !positional[0])
    throw new Error(
      "Usage: druid-ui-build <entry.ts|Cargo.toml|main.c|main.zig> [out-dir] [--language=typescript|rust|c|zig] [--rust] [--watch] [--wit=file] [--name=name] [--document=view.openui]",
    );
  return {
    entry: positional[0] ?? "",
    outDir: typesOnly
      ? (positional[0] ?? "generated")
      : (positional[1] ?? "dist"),
    wit,
    ...(name ? { name } : {}),
    ...(document ? { document } : {}),
    watch,
    ...(language ? { language } : {}),
  };
}
