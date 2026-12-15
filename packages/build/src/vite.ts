import { resolveGuestWit } from "./wit";
import { watch, type FSWatcher } from "chokidar";
import { resolve, dirname, sep } from "node:path";
import type { Plugin, ViteDevServer } from "vite";
import { buildWasm, type BuildOptions } from "./index";
import { buildInput, ignoredGlobs } from "./watch";

export function druidUI(options: BuildOptions): Plugin {
  let root = process.cwd();
  let server: ViteDevServer | undefined;
  let dependencies = new Set<string>();
  let watchDirectories: string[] = [];
  let installedWit: FSWatcher | undefined;
  let running: Promise<void> | undefined;
  let queued = false;
  const resolvedOptions = (): BuildOptions => ({
    ...options,
    entry: resolve(root, options.entry),
    document: options.document ? resolve(root, options.document) : undefined,
    outDir: resolve(root, options.outDir ?? "public/client"),
    stagingDir: options.stagingDir
      ? resolve(root, options.stagingDir)
      : undefined,
    wit: resolveGuestWit(options.wit, root),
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
          for (const file of dependencies) {
            // Vite always ignores node_modules, including explicitly added WIT files.
            if (
              server &&
              file.endsWith(".wit") &&
              file.split(sep).includes("node_modules")
            ) {
              installedWit ??= watch([], { ignoreInitial: true }).on(
                "all",
                (_event, path) => {
                  if (dependencies.has(path)) void rebuild();
                },
              );
              installedWit.add(file);
            } else server?.watcher.add(file);
          }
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
          "@druid-ui/client",
          "@bytecodealliance/jco-transpile",
          "@bytecodealliance/preview2-shim",
        ],
      },
      worker: { format: "es" },
      server: { watch: { ignored: ignoredGlobs } },
    }),
    configResolved(config) {
      root = config.root;
      dependencies = new Set([
        resolve(root, options.entry),
        resolveGuestWit(options.wit, root),
        ...(options.document ? [resolve(root, options.document)] : []),
      ]);
    },
    async configureServer(instance) {
      server = instance;
      server.watcher.add([
        dirname(resolvedOptions().entry),
        dirname(resolvedOptions().wit!),
      ]);
      const onFileAddedOrRemoved = (file: string) => {
        if (buildInput(file, resolvedOptions(), dependencies, watchDirectories))
          void rebuild();
      };
      // Install before the initial build so fixes made during a failing build are observed.
      server.watcher.on("add", onFileAddedOrRemoved);
      await rebuild();
      server.watcher.on("unlink", onFileAddedOrRemoved);
      server.httpServer?.once("close", () => {
        void installedWit?.close();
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
