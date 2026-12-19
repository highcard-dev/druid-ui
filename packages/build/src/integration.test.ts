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
    import {createCanvasClient} from "@druid-ui/client/canvas";
    import {now} from "wasi:clocks/monotonic-clock@0.2.8";
    export const canvasClient=createCanvasClient(({log})=>({init(){log(String(now()));}}));
    export const viewportClient = { async resize() {} };
    export const gameSession = { async suspend() {} };
  `,
  );
  const options = {
    entry,
    outDir: join(outDir, "public"),
    stagingDir: join(outDir, "scratch"),
    wit: "packages/build/test/game/world.wit",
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

it("preserves a guest-defined WASI import in the compiled component", async () => {
  const outDir = await testDirectory("wasi-import-");
  const wit = join(outDir, "world.wit");
  const entry = join(outDir, "guest.ts");
  await writeFile(
    wit,
    `
    package wasi:example;
    interface probe { ping: func(); }
    world page { import probe; export druid:openui/client; }
  `,
  );
  await writeFile(
    entry,
    `
    import { ping } from "wasi:example/probe";
    export const client = { async init() { ping(); }, async handleAction() {} };
  `,
  );
  const { file } = await buildWasm({ entry, outDir, wit });
  expect(await componentWit(await readFile(file))).toContain(
    "import wasi:example/probe;",
  );
}, 120_000);

it("compiles a custom-world guest and runs typed imports, async calls and JSON state through real WASM", async () => {
  const outDir = await testDirectory("wasm-");
  const document = join(outDir, "view.openui");
  await writeFile(document, "test document");
  const result = await buildWasm({
    entry: "packages/build/test/guest.ts",
    outDir,
    wit: "examples/custom-wit/world.wit",
    document,
  });
  expect(result.dependencies).toEqual(
    expect.arrayContaining([
      resolve("packages/build/test/guest.ts"),
      resolve("examples/custom-wit/world.wit"),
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
    wit: "examples/custom-wit/world.wit",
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
    wit: "examples/custom-wit/world.wit",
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
  await writeFile(invalidWit, "package example:invalid; world invalid {}\n");
  await writeFile(invalidGuest, "globalThis.marker = 1;\n");
  await expect(
    buildWasm({
      entry: invalidGuest,
      outDir,
      name: "invalid",
      wit: invalidWit,
    }),
  ).rejects.toThrow("must export druid:openui/client");
}, 120_000);

it("generates types for a custom WIT world", async () => {
  const outDir = await testDirectory("types-");
  await genTypes({
    outDir,
    wit: "examples/custom-wit/world.wit",
  });
  const { readdir } = await import("node:fs/promises");
  expect(
    (await readdir(outDir, { recursive: true })).some((file) =>
      String(file).endsWith(".d.ts"),
    ),
  ).toBe(true);
}, 120_000);

it("requires a single guest world and resolves optional platform interfaces", async () => {
  const outDir = await testDirectory("guest-world-");
  const wit = join(outDir, "world.wit");
  await expect(genTypes({ outDir, wit })).rejects.toThrow(/world.wit/);
  await writeFile(wit, "package example:pages; world first {} world second {}");
  await expect(genTypes({ outDir, wit })).rejects.toThrow();
  await writeFile(
    wit,
    "package example:pages; world page { import missing:package/data; }",
  );
  await expect(genTypes({ outDir, wit })).rejects.toThrow();
  await writeFile(
    wit,
    "package example:pages; world page { import druid:platform/api; export druid:openui/client; }",
  );
  await genTypes({ outDir, wit });
  expect(
    await readFile(join(outDir, "interfaces/druid-platform-api.d.ts"), "utf8"),
  ).toContain("getViewer");
});

it("compiles the canvas world, awaits init, and rejects documents while retaining the artifact", async () => {
  const outDir = await testDirectory("canvas-ts-");
  const options = {
    entry: "packages/build/test/canvas.ts",
    wit: "packages/build/test/canvas/world.wit",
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
  expect(generated.imports.sort()).toEqual([
    "druid:openui/canvas",
    "druid:openui/host",
    "druid:openui/viewport",
  ]);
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
  const { canvasClient, viewportClient, keyboard, pointer } = await module.instantiate(
    (name: string) => WebAssembly.compile(new Uint8Array(files.get(name)!)),
    {
      ...imports,
      "druid:openui/viewport": { getMetrics: () => ({width: 50, height: 25, pixelRatio: 2}) },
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
  await viewportClient.resize({
    width: 50,
    height: 25,
    pixelRatio: 2,
  });
  expect(logs).toEqual(["ready 🌍", "size 50×25"]);
  expect(keyboard).toBeUndefined();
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
    "package example:canvas; interface extension { ping: func(); } world custom-canvas { import druid:openui/host; import druid:openui/canvas; import druid:openui/viewport; export druid:openui/canvas-client; export druid:openui/viewport-client; export druid:openui/pointer; import extension; }",
  );
  const custom = await buildWasm({
    ...options,
    wit: extension,
  });
  expect(custom.dependencies).toContain(extension);
}, 120_000);

it("runs a platform-only page without any browser, state, or tool imports", async () => {
  const outDir = await testDirectory("platform-page-");
  const wit = join(outDir, "world.wit");
  await writeFile(
    wit,
    "package example:visitor; world visitor { import druid:platform/api; export druid:openui/client; }",
  );
  const entry = join(outDir, "guest.ts");
  await writeFile(
    entry,
    `
    import { getViewer, getAvatarUrl, getAvatarPixels } from "druid:platform/api";
    export const client = {
      async init() {
        const { id } = await getViewer();
        if (!id || getAvatarUrl(id) !== 'avatar:' + id) throw Error('avatar URL');
        const { width, height, pixels } = getAvatarPixels(id);
        if (width !== 1 || height !== 1 || pixels[3] !== 255) throw Error('RGBA');
      },
      async handleAction() {},
    };
  `,
  );
  const { file } = await buildWasm({ entry, outDir, wit });
  const bytes = await readFile(file);
  await $init;
  const generated = generate(bytes, {
    name: "client",
    instantiation: { tag: "async" },
    noNodejsCompat: true,
    noTypescript: true,
    base64Cutoff: 0,
  });
  expect(generated.imports).toEqual(["druid:platform/api"]);
  const files = new Map(generated.files);
  const module = await import(
    `data:text/javascript;base64,${Buffer.from(files.get("client.js")!).toString("base64")}`
  );
  let reads = 0;
  const { client } = await module.instantiate(
    (name: string) => WebAssembly.compile(new Uint8Array(files.get(name)!)),
    {
      "druid:platform/api": new Proxy(
        {},
        {
          get: (_, method) => (id: string) => {
            if (method === "getAvatarUrl") return "avatar:" + id;
            if (method === "getAvatarPixels")
              return {
                width: 1,
                height: 1,
                pixels: new Uint8Array([0, 0, 0, 255]),
              };
            if (method !== "getViewer")
              throw new Error(`Unexpected platform call: ${String(method)}`);
            reads++;
            return Promise.resolve({
              id: "550e8400-e29b-41d4-a716-446655440000",
              signedIn: true,
              username: "alice",
            });
          },
        },
      ),
    },
  );
  await client.init();
  expect(reads).toBe(1);
}, 120_000);

it("rejects imports absent from the guest world and conflicting lifecycle exports", async () => {
  const outDir = await testDirectory("undeclared-");
  const entry = join(outDir, "page.ts");
  const wit = join(outDir, "world.wit");
  await writeFile(
    entry,
    'import {log} from "druid:openui/host"; export const client = { async init(){log("ready")}, async handleAction(){} };',
  );
  await writeFile(
    wit,
    "package example:minimal; world page { export druid:openui/client; }",
  );
  await expect(buildWasm({ entry, wit, outDir })).rejects.toThrow(
    /druid:openui\/host.*does not declare/,
  );
  await writeFile(
    wit,
    "package example:minimal; world page { export druid:openui/client; export druid:openui/canvas-client; }",
  );
  await expect(buildWasm({ entry, wit, outDir })).rejects.toThrow(
    /exactly one lifecycle/,
  );
});

it("rejects a canvas entry without resize before publishing", async () => {
  const outDir = await testDirectory("missing-resize-");
  const entry = join(outDir, "guest.ts");
  await writeFile(
    entry,
    "export const canvasClient = { async init() {} }; export const pointer = { async handleEvent() {} };",
  );
  await expect(
    buildWasm({ entry, outDir, wit: "packages/build/test/canvas/world.wit" }),
  ).rejects.toThrow(/viewport|resize/i);
  expect(await readdir(outDir)).not.toContain("guest.wasm");
});
