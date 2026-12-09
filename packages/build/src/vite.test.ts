// @vitest-environment node
import { expect, it, vi, beforeEach } from "vitest";
import { resolve } from "node:path";
import { druidUI } from "./vite";
import { buildWasm } from "./index";
vi.mock("./index", () => ({ buildWasm: vi.fn() }));
const invoke = (hook: any, ...args: any[]) =>
  typeof hook === "function" ? hook(...args) : hook.handler(...args);
beforeEach(() =>
  vi
    .mocked(buildWasm)
    .mockReset()
    .mockResolvedValue({
      file: "/app/public/client/index.wasm",
      dependencies: [
        "/app/src/client/index.ts",
        "/app/world.wit",
        "/app/shared/helper.ts",
      ],
    }),
);
const server = () => ({
  watcher: { add: vi.fn(), on: vi.fn(), off: vi.fn() },
  ws: { send: vi.fn() },
});

it("builds Rust guests, watches Rust/Cargo inputs, and ignores compiler outputs", async () => {
  const plugin = druidUI({
    entry: "guest/Cargo.toml",
    language: "rust",
    name: "index",
    stagingDir: ".cache/guests",
  });
  const host = server();
  vi.mocked(buildWasm).mockResolvedValue({
    file: "/app/public/client/index.wasm",
    dependencies: ["/app/guest/Cargo.toml", "/app/guest/src/lib.rs"],
  });
  invoke(plugin.configResolved, { root: "/app" });
  await invoke(plugin.configureServer, host);
  expect(buildWasm).toHaveBeenCalledWith(
    expect.objectContaining({
      entry: "/app/guest/Cargo.toml",
      stagingDir: "/app/.cache/guests",
      wit: "/app/world.wit",
      language: "rust",
    }),
  );
  await invoke(plugin.handleHotUpdate, { file: "/app/guest/src/new.rs" });
  await invoke(plugin.handleHotUpdate, { file: "/app/guest/Cargo.lock" });
  await invoke(plugin.handleHotUpdate, {
    file: "/app/guest/target/generated.rs",
  });
  expect(buildWasm).toHaveBeenCalledTimes(3);
});

it("watches graph/WIT dependencies and ignores unrelated host changes", async () => {
  const plugin = druidUI({ entry: "src/client/index.ts" });
  const host = server();
  invoke(plugin.configResolved, { root: "/app" });
  await invoke(plugin.configureServer, host);
  await invoke(plugin.handleHotUpdate, { file: "/app/src/App.tsx" });
  expect(buildWasm).toHaveBeenCalledTimes(1);
  await invoke(plugin.handleHotUpdate, { file: "/app/world.wit" });
  await invoke(plugin.handleHotUpdate, { file: "/app/shared/helper.ts" });
  expect(buildWasm).toHaveBeenCalledTimes(3);
  expect(host.watcher.add).toHaveBeenCalledWith("/app/world.wit");
  await invoke(plugin.handleHotUpdate, { file: "/app/other/world.wit" });
  expect(buildWasm).toHaveBeenCalledTimes(3);
  await invoke(plugin.handleHotUpdate, { file: "/app/deps/custom/api.wit" });
  expect(buildWasm).toHaveBeenCalledTimes(4);
});

it("rebuilds a document beside a same-named WASM output", async () => {
  const plugin = druidUI({
    entry: "guest/index.ts",
    document: "guest/index.openui",
    outDir: "guest",
  });
  invoke(plugin.configResolved, { root: "/app" });
  await invoke(plugin.configureServer, server());
  await invoke(plugin.handleHotUpdate, { file: "/app/guest/index.openui" });
  await invoke(plugin.handleHotUpdate, { file: "/app/guest/index.wasm" });
  expect(buildWasm).toHaveBeenCalledTimes(2);
});

it("reports build failures without reloading and recovers on the next change", async () => {
  const plugin = druidUI({ entry: "src/client/index.ts" });
  const host = server();
  invoke(plugin.configResolved, { root: "/app" });
  await invoke(plugin.configureServer, host);
  host.ws.send.mockClear();
  vi.mocked(buildWasm).mockRejectedValueOnce(new Error("Syntax error"));
  await invoke(plugin.handleHotUpdate, { file: "/app/src/client/index.ts" });
  expect(host.ws.send).toHaveBeenCalledWith(
    expect.objectContaining({ type: "error" }),
  );
  expect(host.ws.send).not.toHaveBeenCalledWith({ type: "full-reload" });
  await invoke(plugin.handleHotUpdate, { file: "/app/src/client/index.ts" });
  expect(host.ws.send).toHaveBeenLastCalledWith({ type: "full-reload" });
});

it("serializes overlapping rebuilds and queues a final rebuild", async () => {
  const plugin = druidUI({ entry: "src/client/index.ts" });
  const host = server();
  invoke(plugin.configResolved, { root: "/app" });
  await invoke(plugin.configureServer, host);
  let release!: () => void;
  vi.mocked(buildWasm).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = () =>
          resolve({
            file: "index.wasm",
            dependencies: ["/app/src/client/index.ts"],
          });
      }),
  );
  const first = invoke(plugin.handleHotUpdate, {
    file: "/app/src/client/index.ts",
  });
  const second = invoke(plugin.handleHotUpdate, {
    file: "/app/src/client/index.ts",
  });
  expect(buildWasm).toHaveBeenCalledTimes(2);
  release();
  await Promise.all([first, second]);
  expect(buildWasm).toHaveBeenCalledTimes(3);
});

for (const language of ["c", "zig"] as const) {
  it(`${language}: watches native inputs and add/unlink events while ignoring outputs`, async () => {
    const plugin = druidUI({ entry: `guest/main.${language}`, language });
    const host = server();
    invoke(plugin.configResolved, { root: "/app" });
    await invoke(plugin.configureServer, host);
    for (const file of [
      "settings.h",
      "helper.c",
      "extension.wit",
      ...(language === "zig" ? ["helper.zig"] : []),
    ])
      await invoke(plugin.handleHotUpdate, { file: `/app/guest/${file}` });
    const count = vi.mocked(buildWasm).mock.calls.length;
    for (const file of [
      ".zig-cache/helper.zig",
      "zig-out/helper.zig",
      ".build-abc/helper.c",
      ".wit-abc/generated.wit",
      "node_modules/helper.c",
    ])
      await invoke(plugin.handleHotUpdate, { file: `/app/guest/${file}` });
    expect(buildWasm).toHaveBeenCalledTimes(count);
    const added = host.watcher.on.mock.calls.find(
      ([event]) => event === "add",
    )![1];
    added(`/app/guest/new.${language}`);
    await vi.waitFor(() => expect(buildWasm).toHaveBeenCalledTimes(count + 1));
    const removed = host.watcher.on.mock.calls.find(
      ([event]) => event === "unlink",
    )![1];
    removed(`/app/guest/new.${language}`);
    await vi.waitFor(() => expect(buildWasm).toHaveBeenCalledTimes(count + 2));
  });
}

it("watches newly added shared Cargo workspace modules and ignores workspace caches", async () => {
  vi.mocked(buildWasm).mockResolvedValue({
    file: "game.wasm",
    dependencies: ["/app/guest/scenes/game/src/lib.rs"],
    watchDirectories: ["/app/guest"],
  });
  const plugin = druidUI({
    entry: "guest/scenes/game/Cargo.toml",
    language: "rust",
    wit: "guest/scenes/game/world.wit",
  });
  const host = server();
  invoke(plugin.configResolved, { root: "/app" });
  await invoke(plugin.configureServer, host);
  expect(host.watcher.add).toHaveBeenCalledWith(["/app/guest"]);
  await invoke(plugin.handleHotUpdate, { file: "/app/guest/shared/new.rs" });
  await invoke(plugin.handleHotUpdate, { file: "/app/guest/Cargo.lock" });
  await invoke(plugin.handleHotUpdate, {
    file: "/app/guest/target/generated.rs",
  });
  expect(buildWasm).toHaveBeenCalledTimes(3);
});
