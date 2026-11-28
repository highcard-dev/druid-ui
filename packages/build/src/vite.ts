import { resolve, dirname } from "node:path";
import type { Plugin, ViteDevServer } from "vite";
import { buildWasm, type BuildOptions } from "./index";
import { buildInput, ignoredGlobs } from "./watch";

export function druidUI(options: BuildOptions): Plugin {
  let root = process.cwd();
  let server: ViteDevServer | undefined;
  let dependencies = new Set<string>();
  let watchDirectories: string[] = [];
  let running: Promise<void> | undefined;
  let queued = false;
  const resolvedOptions = (): BuildOptions => ({
    ...options,
    entry: resolve(root, options.entry),
    document: options.document ? resolve(root, options.document) : undefined,
    outDir: resolve(root, options.outDir ?? "public/client"),
    stagingDir: options.stagingDir ? resolve(root, options.stagingDir) : undefined,
    witFiles: options.witFiles?.map((file) => resolve(root, file)),
  });
  const rebuild = (): Promise<void> => {
    queued = true;
    if (running) return running;
    running = (async () => {
      do {
        queued = false;
        try {
          const result = await buildWasm(resolvedOptions());
          dependencies = new Set(result.dependencies);
          watchDirectories = result.watchDirectories ?? [];
          for (const file of dependencies) server?.watcher.add(file);
          server?.watcher.add(watchDirectories);
          if (server) server.ws.send({ type: "full-reload" });
        } catch (error) {
          if (!server) throw error;
          server.ws.send({
            type: "error",
            err: {
              message: error instanceof Error ? error.message : String(error),
              stack: error instanceof Error ? (error.stack ?? "") : "",
            },
          });
        }
      } while (queued);
    })().finally(() => {
      running = undefined;
      if (queued) return rebuild();
    });
    return running;
  };
  return {
    name: "druid-openui",
    config: () => ({
      optimizeDeps: {
        exclude: [
          "@bytecodealliance/jco-transpile/component",
          "@druid-ui/host",
        ],
      },
      worker: { format: "es" },
      server: { watch: { ignored: ignoredGlobs } },
    }),
    configResolved(config) {
      root = config.root;
      dependencies = new Set([
        resolve(root, options.entry),
        ...(options.witFiles ?? []).map((file) => resolve(root, file)),
        ...(options.document ? [resolve(root, options.document)] : []),
      ]);
    },
    async configureServer(instance) {
      server = instance;
      await rebuild();
      server.watcher.add(dirname(resolvedOptions().entry));
      const onFileAddedOrRemoved = (file: string) => {
        if (buildInput(file, resolvedOptions(), dependencies, watchDirectories))
          void rebuild();
      };
      server.watcher.on("add", onFileAddedOrRemoved);
      server.watcher.on("unlink", onFileAddedOrRemoved);
      server.httpServer?.once("close", () => {
        instance.watcher.off("add", onFileAddedOrRemoved);
        instance.watcher.off("unlink", onFileAddedOrRemoved);
      });
    },
    async buildStart() {
      if (!server) await rebuild();
    },
    async handleHotUpdate(context) {
      if (
        buildInput(
          context.file,
          resolvedOptions(),
          dependencies,
          watchDirectories,
        )
      ) {
        await rebuild();
        return [];
      }
    },
  };
}
