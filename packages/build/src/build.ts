import { detectUIMode, findOpenUiDocument } from "@druid-ui/client/format";
import { embedOpenUi } from "./document";
import {
  componentWit,
  componentWitMetadataForWorld,
} from "@bytecodealliance/jco-transpile/wasm-tools";
import {
  mkdir,
  mkdtemp,
  writeFile,
  readFile,
  rename,
  rm,
} from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import type { BuildOptions, BuildResult } from "./types";
import { rustBuilder } from "./languages/rust";
import { typescriptBuilder } from "./languages/typescript";
import { cBuilder } from "./languages/c";
import { zigBuilder } from "./languages/zig";
import { withWit } from "./wit";

export const builders = {
  typescript: typescriptBuilder,
  rust: rustBuilder,
  c: cBuilder,
  zig: zigBuilder,
};

export async function buildWasm(options: BuildOptions): Promise<BuildResult> {
  const entry = resolve(options.entry);
  const outDir = resolve(options.outDir ?? "dist");
  const name = options.name ?? basename(entry).replace(/\.[^.]+$/, "");
  if (!/^[a-zA-Z0-9_-]+$/.test(name))
    throw new Error("Artifact name must be a filename without a path");
  await mkdir(outDir, { recursive: true });
  const stagingRoot = options.stagingDir ? resolve(options.stagingDir) : outDir;
  if (stagingRoot !== outDir) await mkdir(stagingRoot, { recursive: true });
  const staging = await mkdtemp(join(stagingRoot, ".build-"));
  try {
    const builder = builders[options.language ?? "typescript"];
    if (!builder)
      throw new Error(`Unsupported guest language: ${options.language}`);
    const { value: guest, dependencies: witFiles } = await withWit(
      { ...options, outDir: staging },
      async (witDir) => {
        const { exports } = await componentWitMetadataForWorld(
          { tag: "path", val: witDir },
          undefined,
        );
        detectUIMode(
          exports.map(
            (item) => `${item.namespace}:${item.package}/${item.interface}`,
          ),
        );
        return builder.build({
          entry,
          stagingDir: staging,
          outDir,
          name,
          witDir,
        });
      },
    );
    const { component, dependencies: sources, watchDirectories } = guest;
    const contract = await componentWit(component);
    const mode = detectUIMode(
      Array.from(
        contract.matchAll(/^\s*export ([^;\s]+);/gm),
        (match) => match[1]!,
      ),
    );
    if (
      mode === "canvas" &&
      (options.document || findOpenUiDocument(component) !== undefined)
    ) {
      throw new Error(
        "Canvas guests must not contain an OpenUI document or use --document",
      );
    }
    const candidate = join(staging, `${name}.wasm`);
    const artifact = options.document
      ? await embedOpenUi(component, await readFile(resolve(options.document)))
      : component;
    await writeFile(candidate, artifact);
    const file = join(outDir, `${name}.wasm`);
    await rename(candidate, file);
    return {
      file,
      ...(watchDirectories ? { watchDirectories } : {}),
      dependencies: [
        ...sources,
        ...witFiles,
        ...(options.document ? [resolve(options.document)] : []),
      ],
    };
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
