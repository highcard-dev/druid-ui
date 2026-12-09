#!/usr/bin/env node
import { resolveGuestWit } from "../wit";
import { watch } from "chokidar";
import { dirname, resolve } from "node:path";
import { buildWasm } from "../index";
import { parseOptions } from "./options";
import { buildInput, ignoredBuildPath } from "../watch";
try {
  const options = parseOptions(process.argv.slice(2));
  let running = false;
  let queued = false;
  let dependencies = new Set<string>([resolveGuestWit(options.wit)]);
  let watchDirectories: string[] = [];
  const watcher = options.watch
    ? watch(
        [
          dirname(resolve(options.entry)),
          dirname(resolveGuestWit(options.wit)),
          ...(options.document ? [options.document] : []),
        ],
        {
          ignoreInitial: true,
          ignored: (file) =>
            !dependencies.has(resolve(file)) && ignoredBuildPath(file, options),
        },
      )
    : undefined;
  const rebuild = async () => {
    queued = true;
    if (running) return;
    running = true;
    do {
      queued = false;
      try {
        const result = await buildWasm(options);
        dependencies = new Set(result.dependencies);
        watchDirectories = result.watchDirectories ?? [];
        watcher?.add([...result.dependencies, ...watchDirectories]);
        console.log(`Built ${result.file}`);
      } catch (error) {
        if (!watcher) throw error;
        console.error(error);
      }
    } while (queued);
    running = false;
  };
  watcher?.on("all", (_event, file) => {
    if (buildInput(file, options, dependencies, watchDirectories))
      void rebuild();
  });
  if (watcher) {
    await new Promise<void>((done, reject) => {
      watcher.once("ready", done);
      watcher.once("error", reject);
    }).catch(async (error) => {
      await watcher.close();
      throw error;
    });
  }
  await rebuild();
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
