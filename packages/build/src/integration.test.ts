// @vitest-environment node
import { testDirectory } from "../test/directory";
import { readOpenUiDocument } from "@druid-ui/client/format";
import { expect, it } from "vitest";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { generate, $init } from "@bytecodealliance/jco-transpile/component";
import { buildWasm, genTypes } from "./index";
import { createToolSession } from "../../host/src/tools";
import type { ClientExports } from "@druid-ui/client/types";
import { componentWit } from "@bytecodealliance/jco-transpile/wasm-tools";

it("builds the additive game world without trapping explicitly requested WASI imports and watches vendored dependencies", async () => {
  const outDir = await testDirectory("game-world-");
  const entry = join(outDir, "game.ts");
  await writeFile(
    entry,
    `
    import {createGameClient} from "@druid-ui/client/game";
    import {now} from "wasi:clocks/monotonic-clock@0.2.8";
    const app=createGameClient(({log})=>({init(){log(String(now()));}}));
    export const {canvasClient,keyboard,pointer,gameSession}=app;
  `,
  );
  const options = {
    entry,
    outDir: join(outDir, "public"),
    stagingDir: join(outDir, "scratch"),
    worldName: "druid-game",
    name: "game",
  };
  const result = await buildWasm(options);
  expect(await readdir(options.outDir)).toEqual(["game.wasm"]);
  expect(await readdir(options.stagingDir)).toEqual([]);
  const contract = await componentWit(await readFile(result.file));
  expect(contract).toContain("export druid:openui/canvas-client;");
  expect(contract).toContain("export druid:openui/game-session;");
  expect(contract).toMatch(/import wasi:clocks\/monotonic-clock@0\.2\./);
  expect(result.dependencies).toContain(
    resolve("packages/client/wit/deps/clocks/monotonic-clock.wit"),
  );
  const original = await readFile(result.file);
  await writeFile(entry, "invalid source !!!");
  await expect(buildWasm(options)).rejects.toThrow();
  expect(await readdir(options.stagingDir)).toEqual([]);
  expect(await readFile(result.file)).toEqual(original);
}, 120000);

it("compiles a custom-world guest and runs typed imports, async calls and JSON state through real WASM", async () => {
  const outDir = await testDirectory("wasm-");
  const document = join(outDir, "view.openui");
  await writeFile(document, "test document");
  const result = await buildWasm({
    entry: "packages/build/test/guest.ts",
    outDir,
    witFiles: ["examples/custom-wit/wit/extension.wit"],
    worldName: "custom-client",
    document,
  });
  expect(result.dependencies).toEqual(
    expect.arrayContaining([
      resolve("packages/build/test/guest.ts"),
      resolve("examples/custom-wit/wit/extension.wit"),
      document,
    ]),
  );
  expect(
    result.dependencies.some((file) => file.endsWith("/wit/client.wit")),
  ).toBe(true);
  expect(readOpenUiDocument(await readFile(result.file))).toBe("test document");
  await $init;
  const generated = generate(await readFile(result.file), {
    name: "client",
    instantiation: { tag: "async" },
    noTypescript: true,
    noNodejsCompat: true,
    base64Cutoff: 0,
  });
  const files = new Map(generated.files);
  const module = await import(
    `data:text/javascript;base64,${Buffer.from(files.get("client.js")!).toString("base64")}`
  );
  const state = new Map<string, string>([
    ["$input", '{"nested":[1,true,null]}'],
  ]);
  const controller = new AbortController();
  const pending = new Map<string, (value: string) => void>();
  const session = createToolSession(controller.signal, () => ({
    deferred: (params) =>
      new Promise<string>((resolve) => {
        pending.set(String(params.target), resolve);
      }),
    fail: () => {
      throw new Error("Tool failed");
    },
  }));
  const { client }: { client: ClientExports } = await module.instantiate(
    async (name: string) =>
      WebAssembly.compile(new Uint8Array(files.get(name)!)),
    {
      "example:custom/extension": { greet: (name: string) => `Hello ${name}` },
      "druid:openui/host": { log: console.info, call: session.call },
      "druid:openui/state": {
        getValue: (name: string) => state.get(name),
        setValue: (name: string, json: string) => {
          if (!controller.signal.aborted) state.set(name, json);
        },
      },
    },
  );
  await client.init();
  expect(state.get("$greeting")).toBe('"Hello SDK"');
  expect(JSON.parse(state.get("$initial")!)).toEqual({
    nested: [1, true, null],
  });
  const first = client.handleAction("deferred", '{"target":"$first"}');
  const second = client.handleAction("deferred", '{"target":"$second"}');
  await expect.poll(() => pending.size).toBe(2);
  pending.get("$second")!("second");
  pending.get("$first")!("first");
  await Promise.all([first, second]);
  await expect.poll(() => state.get("$first")).toBe('"first"');
  expect(state.get("$second")).toBe('"second"');
  await client.handleAction("fail", '{"target":"$error"}');
  await expect.poll(() => state.get("$error")).toContain("Tool failed");
  await client.handleAction("unknown", '{"target":"$unknown"}');
  await expect.poll(() => state.get("$unknown")).toContain("Unknown host tool");
  const stale = client.handleAction("deferred", '{"target":"$stale"}');
  await expect.poll(() => pending.has("$stale")).toBe(true);
  controller.abort();
  await stale;
  pending.get("$stale")!("stale");
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(state.has("$stale")).toBe(false);

  const firstArtifact = await readFile(result.file);
  await writeFile(document, "updated document 🌍");
  await buildWasm({
    entry: "packages/build/test/guest.ts",
    outDir,
    witFiles: ["examples/custom-wit/wit/extension.wit"],
    worldName: "custom-client",
    document,
  });
  expect(readOpenUiDocument(await readFile(result.file))).toBe(
    "updated document 🌍",
  );
  expect(await readFile(result.file)).not.toEqual(firstArtifact);
  const originalArtifact = await readFile(result.file);
  const recoveryGuest = join(outDir, "recovery.ts");
  const options = {
    entry: recoveryGuest,
    outDir,
    name: "guest",
    witFiles: ["examples/custom-wit/wit/extension.wit"],
    worldName: "custom-client",
  };
  await writeFile(recoveryGuest, "this is invalid TypeScript!");
  await expect(buildWasm(options)).rejects.toThrow();
  expect(Buffer.compare(await readFile(result.file), originalArtifact)).toBe(0);
  await writeFile(
    recoveryGuest,
    await readFile("packages/build/test/guest.ts"),
  );
  const recovered = await buildWasm(options);
  expect(recovered.file).toBe(result.file);
  expect((await readFile(recovered.file)).subarray(0, 4)).toEqual(
    Buffer.from([0, 97, 115, 109]),
  );

  const invalidWit = join(outDir, "invalid.wit");
  const invalidGuest = join(outDir, "invalid.ts");
  await writeFile(invalidWit, "package druid:openui; world invalid {}\n");
  await writeFile(invalidGuest, "globalThis.marker = 1;\n");
  await expect(
    buildWasm({
      entry: invalidGuest,
      outDir,
      name: "invalid",
      witFiles: [invalidWit],
      worldName: "invalid",
    }),
  ).rejects.toThrow("must export druid:openui/client");
}, 120_000);

it("generates types for a custom WIT world", async () => {
  const outDir = await testDirectory("types-");
  await genTypes({
    outDir,
    witFiles: ["examples/custom-wit/wit/extension.wit"],
    worldName: "custom-client",
  });
  const { readdir } = await import("node:fs/promises");
  expect(
    (await readdir(outDir, { recursive: true })).some((file) =>
      String(file).endsWith(".d.ts"),
    ),
  ).toBe(true);
}, 120_000);

it("resolves the version in a fully qualified custom world", async () => {
  const outDir = await testDirectory("qualified-world-");
  const witFiles = await Promise.all(
    [
      ["1.0.0", "bool"],
      ["2.0.0", "string"],
    ].map(async ([version, result]) => {
      const file = join(outDir, version + ".wit");
      await writeFile(
        file,
        `package example:versions@${version}; world ui { export show: func() -> ${result}; }`,
      );
      return file;
    }),
  );
  await expect(
    genTypes({ outDir, witFiles, worldName: "example:versions/ui" }),
  ).rejects.toThrow("unambiguously");
  await genTypes({ outDir, witFiles, worldName: "example:versions/ui@2.0.0" });
  expect(await readFile(join(outDir, "ui@2.0.0.d.ts"), "utf8")).toContain(
    "show(): string",
  );
});

it("compiles the canvas world, awaits init, and rejects documents while retaining the artifact", async () => {
  const outDir = await testDirectory("canvas-ts-");
  const options = {
    entry: "packages/build/test/canvas.ts",
    worldName: "druid-canvas",
    outDir,
  };
  const result = await buildWasm(options);
  const original = await readFile(result.file);
  await $init;
  const generated = generate(original, {
    name: "client",
    instantiation: { tag: "async" },
    noTypescript: true,
    noNodejsCompat: true,
    base64Cutoff: 0,
  });
  expect(generated.exports.map(([name]) => name)).toContain(
    "druid:openui/canvas-client",
  );
  expect(generated.exports.map(([name]) => name)).not.toContain(
    "druid:openui/client",
  );
  const files = new Map(generated.files);
  const module = await import(
    `data:text/javascript;base64,${Buffer.from(files.get("client.js")!).toString("base64")}`
  );
  let release!: (value: string) => void;
  const logs: string[] = [];
  const imports = Object.fromEntries(
    ["animation", "canvas", "webgl", "webgpu", "audio", "video", "http"].map(
      (name) => [
        `druid:openui/${name}`,
        new Proxy(
          {},
          {
            get: () => () => {
              throw new Error("Unexpected browser call");
            },
          },
        ),
      ],
    ),
  );
  const { canvasClient, keyboard, pointer } = await module.instantiate(
    (name: string) => WebAssembly.compile(new Uint8Array(files.get(name)!)),
    {
      ...imports,
      "druid:openui/host": {
        log: (message: string) => logs.push(message),
        call: () =>
          new Promise<string>((resolve) => {
            release = resolve;
          }),
      },
    },
  );
  const init = canvasClient.init(7);
  await expect.poll(() => typeof release).toBe("function");
  expect(logs).toEqual([]);
  release('"ready 🌍"');
  await init;
  await canvasClient.resize({
    cssWidth: 50,
    cssHeight: 25,
    backingWidth: 100,
    backingHeight: 50,
    pixelRatio: 2,
  });
  expect(logs).toEqual(["ready 🌍", "size 100×50"]);
  expect(keyboard.handleEvent).toBeTypeOf("function");
  expect(pointer.handleEvent).toBeTypeOf("function");
  const document = join(outDir, "view.openui");
  await writeFile(document, "root = Canvas()");
  await expect(buildWasm({ ...options, document })).rejects.toThrow(
    "Canvas guests must not contain an OpenUI document",
  );
  expect(await readFile(result.file)).toEqual(original);
  const extension = join(outDir, "extension.wit");
  await writeFile(
    extension,
    "package example:canvas; interface extension { ping: func(); } world custom-canvas { include druid:openui/druid-canvas; import extension; }",
  );
  const custom = await buildWasm({
    ...options,
    worldName: "custom-canvas",
    witFiles: [extension],
  });
  expect(custom.dependencies).toContain(extension);
}, 120_000);
