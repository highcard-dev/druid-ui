import { build } from "esbuild";
import { componentize } from "componentize-qjs";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { LanguageBuilder } from "./types";
import { componentWitMetadataForWorld } from "@bytecodealliance/jco-transpile/wasm-tools";

export const typescriptBuilder: LanguageBuilder = {
  async build({ entry, stagingDir, name, witDir, worldName }) {
    const sourcePath = join(stagingDir, `${name}.js`);
    const bundle = await build({
      entryPoints: [entry],
      bundle: true,
      format: "esm",
      platform: "neutral",
      outfile: sourcePath,
      metafile: true,
      plugins: [
        {
          name: "wit-imports",
          setup(builder) {
            builder.onResolve(
              { filter: /^[a-z][a-z0-9-]*:[^/]+\// },
              (args) => ({ path: args.path, external: true }),
            );
          },
        },
      ],
    });
    const jsSource = await readFile(sourcePath, "utf8");
    const metadata = await componentWitMetadataForWorld(
      { tag: "path", val: witDir },
      worldName,
    );
    const usesWasi = metadata.imports.some((item) => item.namespace === "wasi");
    const result = await componentize({
      jsSource,
      jsPath: sourcePath,
      witPath: witDir,
      world: worldName,
      // Keep explicitly requested portable WASI imports. The host denies the
      // extra QuickJS runtime capabilities instead of granting native access.
      stubWasi: !usesWasi,
      optSize: true,
    });
    return {
      component: result.component,
      dependencies: Object.keys(bundle.metafile!.inputs).map((file) =>
        resolve(file),
      ),
    };
  },
};
