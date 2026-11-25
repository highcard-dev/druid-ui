// Acceptance gate for combining native async exports with suspending WASI calls.
// Deliberately independent of production host code and browser DOM adapters.
import assert from "node:assert/strict";
import { cp, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { componentWit } from "@bytecodealliance/jco-transpile/wasm-tools";
import {
  monotonicClock,
  wallClock,
} from "../node_modules/@bytecodealliance/preview2-shim/dist/browser/clocks.js";
import { poll } from "../node_modules/@bytecodealliance/preview2-shim/dist/browser/io.js";
import { random } from "../node_modules/@bytecodealliance/preview2-shim/dist/browser/random.js";

const root = resolve(".verification/p0-interop");
const fixture = resolve("tests/fixtures/game-interop");
process.env.CARGO_TARGET_DIR ??= resolve(".verification/game-interop-target");
await mkdir(`${root}/wit`, { recursive: true });
await cp(resolve("packages/client/wit/deps"), `${root}/wit/deps`, {
  recursive: true,
});
await cp(`${fixture}/world.wit`, `${root}/wit/world.wit`);
const hostRequire = createRequire(
  new URL("../packages/host/package.json", import.meta.url),
);
const { generate, $init } = await import(
  pathToFileURL(
    hostRequire.resolve("@bytecodealliance/jco-transpile/component"),
  )
);
await $init;

async function exercise(language, component) {
  await writeFile(`${root}/${language}.wasm`, component);
  const contract = await componentWit(component);
  await writeFile(`${root}/${language}.wit`, contract);
  const { files } = generate(component, {
    name: "client",
    instantiation: { tag: "async" },
    noTypescript: true,
    noNodejsCompat: true,
    base64Cutoff: 0,
    asyncMode: { tag: "jspi", val: { imports: ["*"], exports: ["*"] } },
  });
  const assets = new Map(files);
  const javascript = assets.get("client.js");
  await writeFile(`${root}/${language}.js`, javascript);
  const { instantiate } = await import(
    `data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`
  );
  const values = new Map();
  const delay = () => new Promise((resolve) => setTimeout(resolve, 5));
  class Bucket {
    async get(key) {
      await delay();
      return values.get(key)?.slice();
    }
    async set(key, value) {
      await delay();
      values.set(key, value.slice());
    }
    async delete(key) {
      await delay();
      values.delete(key);
    }
    async exists(key) {
      await delay();
      return values.has(key);
    }
    async listKeys() {
      await delay();
      return { keys: [...values.keys()], cursor: undefined };
    }
  }
  const calls = [];
  const controller = new AbortController();
  const denied = new Proxy(
    {},
    {
      get(_, name) {
        const trap = () => {
          throw new Error(
            `Unavailable QuickJS runtime capability: ${String(name)}`,
          );
        };
        trap.prototype = new Proxy({}, { get: () => trap });
        return trap;
      },
    },
  );
  const inertRuntime = Object.fromEntries(
    [...contract.matchAll(/^\s*import (wasi:[^;]+);/gm)].map(([, name]) => [
      name.replace(/@[^@]+$/, ""),
      denied,
    ]),
  );
  const { client: instance } = await instantiate(
    (name) => WebAssembly.compile(assets.get(name)),
    {
      ...inertRuntime,
      "wasi:keyvalue/store": {
        Bucket,
        async open(name) {
          assert.equal(name, "default");
          await delay();
          return new Bucket();
        },
      },
      "wasi:clocks/monotonic-clock": monotonicClock,
      "wasi:clocks/wall-clock": wallClock,
      "wasi:io/poll": poll,
      "wasi:random/random": random,
      "test:druid-interop/host": {
        async delayed(value) {
          calls.push(value);
          if (value === "cancel")
            return new Promise((resolve, reject) => {
              const abort = () => reject("host cancelled 🌳");
              controller.signal.addEventListener("abort", abort, {
                once: true,
              });
              setTimeout(() => {
                controller.signal.removeEventListener("abort", abort);
                if (!controller.signal.aborted) resolve("late");
              }, 30);
            });
          await delay();
          if (value === "reject") throw "host rejected 🌳";
          return value;
        },
      },
    },
  );
  assert.equal(await instance.init(), "ready 🌳");
  assert.deepEqual(
    await Promise.all([
      instance.handleAction("first"),
      instance.handleAction("second"),
    ]),
    ["first", "second"],
  );
  await assert.rejects(instance.handleAction("reject"), (error) =>
    String(error).includes("host rejected 🌳"),
  );
  const cancelled = instance.handleAction("cancel");
  for (let i = 0; i < 100 && !calls.includes("cancel"); i++) await delay();
  controller.abort();
  await assert.rejects(cancelled, (error) =>
    String(error).includes("host cancelled 🌳"),
  );
  assert.deepEqual(calls, ["ready 🌳", "first", "second", "reject", "cancel"]);
  console.log(
    `PASS ${language}: native async, delayed storage resources, timer polling, clocks, random and concurrent host calls`,
  );
}

// The probe exports its own test lifecycle. Compile with the SDK's language
// builders directly, before the public build step validates a Druid lifecycle.
const modulePath = `${root}/builders.mjs`;
await build({
  entryPoints: ["packages/build/src/build.ts"],
  outfile: modulePath,
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
});
const { builders } = await import(pathToFileURL(modulePath));
const entries = {
  rust: "Cargo.toml",
  typescript: "main.ts",
  c: "main.c",
  zig: "main.zig",
};
const requested = process.argv.slice(2);
for (const language of requested.length ? requested : Object.keys(entries)) {
  assert(
    Object.hasOwn(entries, language),
    `Unknown fixture language: ${language}`,
  );
  const stagingDir = `${root}/${language}`;
  await mkdir(stagingDir, { recursive: true });
  const { component } = await builders[language].build({
    entry: `${fixture}/${entries[language]}`,
    stagingDir,
    name: "probe",
    witDir: `${root}/wit`,
    worldName: "game-interop",
  });
  await exercise(language, component);
}
