import { afterEach, expect, it, vi } from "vitest";
import { createWasi } from "./wasi";
import { createStorage } from "./storage";
import { sampleGamepads } from "./gamepad";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function service<T>(
  services: ReturnType<typeof createWasi>,
  group: string,
  method: string,
  ...args: unknown[]
): T {
  const fn = services[group]![method];
  if (typeof fn !== "function") throw new Error("Missing service method");
  return fn(...args);
}
type Timer = {
  ready(): boolean;
  block(): Promise<void>;
  [Symbol.dispose](): void;
};

it("keeps wall-clock units separate from monotonic deadlines and never fires a timer early", async () => {
  vi.useFakeTimers({
    toFake: ["Date", "performance", "setTimeout", "clearTimeout"],
  });
  vi.setSystemTime(new Date("2026-11-25T12:00:00.500Z"));
  const services = createWasi(new AbortController().signal);
  expect(service(services, "wasi:clocks/wall-clock", "now")).toEqual({
    seconds: 1795608000n,
    nanoseconds: 500000000,
  });
  const start = service<bigint>(services, "wasi:clocks/monotonic-clock", "now");
  const timer = service<Timer>(
    services,
    "wasi:clocks/monotonic-clock",
    "subscribeDuration",
    20000000n,
  );
  let resolved = false;
  void timer.block().then(() => {
    resolved = true;
  });
  await vi.advanceTimersByTimeAsync(19);
  expect(timer.ready()).toBe(false);
  expect(resolved).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(resolved).toBe(true);
  expect(
    service<bigint>(services, "wasi:clocks/monotonic-clock", "now") - start,
  ).toBe(20000000n);
  timer[Symbol.dispose]();
});

it("chunks long timers and cancels pending pollables on session disposal", async () => {
  vi.useFakeTimers({ toFake: ["performance", "setTimeout", "clearTimeout"] });
  const controller = new AbortController();
  const services = createWasi(controller.signal);
  const timer = service<Timer>(
    services,
    "wasi:clocks/monotonic-clock",
    "subscribeDuration",
    3000000000000000n,
  );
  const rejected = expect(timer.block()).rejects.toThrow("disposed");
  await vi.advanceTimersByTimeAsync(0x7fffffff);
  expect(timer.ready()).toBe(false);
  controller.abort();
  await rejected;
  expect(vi.getTimerCount()).toBe(0);
});

it("uses Web Crypto in bounded chunks and keeps insecure seeds scoped to one instance", () => {
  const cryptoCall = vi.spyOn(crypto, "getRandomValues");
  const services = createWasi(new AbortController().signal);
  expect(
    service<Uint8Array>(
      services,
      "wasi:random/random",
      "getRandomBytes",
      70000n,
    ),
  ).toHaveLength(70000);
  expect(cryptoCall).toHaveBeenCalledTimes(2);
  const seed = service(services, "wasi:random/insecure-seed", "insecureSeed");
  expect(service(services, "wasi:random/insecure-seed", "insecureSeed")).toBe(
    seed,
  );
  expect(cryptoCall).toHaveBeenCalledTimes(4);
  service(
    createWasi(new AbortController().signal),
    "wasi:random/insecure-seed",
    "insecureSeed",
  );
  expect(cryptoCall).toHaveBeenCalledTimes(6);
  expect(() =>
    service(services, "wasi:random/random", "getRandomBytes", -1n),
  ).toThrow("u64");
  expect(() =>
    service(services, "wasi:random/random", "getRandomBytes", 1048577n),
  ).toThrow("1 MiB");
});

it("requires a trusted save scope and reports missing storage rather than using memory", async () => {
  const controller = new AbortController();
  expect(() => createStorage(controller.signal).open("default")).toThrow();
  const storage = createStorage(controller.signal, {
    storageId: "game",
    maxValueBytes: 4,
  });
  expect(() => storage.open("other")).toThrow();
  vi.stubGlobal("indexedDB", undefined);
  expect(() => storage.open("default")).toThrow(expect.objectContaining({
    tag: "other", val: "IndexedDB is unavailable",
  }));
  vi.stubGlobal("indexedDB", { open: vi.fn() });
  const bucket = storage.open("default");
  await expect(bucket.set("key", new Uint8Array(5))).rejects.toMatchObject({
    tag: "other",
    val: expect.stringContaining("value"),
  });
  vi.stubGlobal("indexedDB", undefined);
  await expect(bucket.get("key")).rejects.toMatchObject({
    tag: "other",
    val: "IndexedDB is unavailable",
  });
  controller.abort();
  await expect(bucket.get("key")).rejects.toMatchObject({
    val: expect.stringContaining("disposed"),
  });
});

it("normalizes gamepad snapshots and supplies neutral input outside active focus", () => {
  vi.stubGlobal("navigator", {
    getGamepads: () => [
      null,
      {
        connected: true,
        index: 1,
        id: "fixture",
        mapping: "standard",
        timestamp: 20,
        axes: [-2, 0.3, NaN],
        buttons: [{ value: 2, pressed: true, touched: true }],
      },
    ],
  });
  expect(sampleGamepads(false)).toEqual([]);
  expect(sampleGamepads(true)).toEqual([
    {
      index: 1,
      id: "fixture",
      mapping: "standard",
      timestamp: 20,
      axes: Float32Array.of(-1, 0.3, 0),
      buttons: [{ value: 1, pressed: true, touched: true }],
    },
  ]);
});

it("shares the handle budget between timer resources and save buckets", () => {
  const controller = new AbortController();
  vi.stubGlobal("indexedDB", { open: vi.fn() });
  const services = createWasi(controller.signal, {
    storageId: "budget",
    maxResources: 2,
  });
  const timer = service<Timer>(
    services,
    "wasi:clocks/monotonic-clock",
    "subscribeDuration",
    1000000n,
  );
  const bucket = service<{ [Symbol.dispose](): void }>(
    services,
    "wasi:keyvalue/store",
    "open",
    "default",
  );
  expect(() =>
    service(
      services,
      "wasi:clocks/monotonic-clock",
      "subscribeDuration",
      1000000n,
    ),
  ).toThrow("resource limit");
  bucket[Symbol.dispose]();
  const replacement = service<Timer>(
    services,
    "wasi:clocks/monotonic-clock",
    "subscribeDuration",
    1000000n,
  );
  replacement[Symbol.dispose]();
  timer[Symbol.dispose]();
  controller.abort();
});

it("isolates connected cache mounts by consumer and provider, with no inherited filesystem", async () => {
  const roots: string[] = [];
  const root = {
    async getDirectoryHandle(name: string) {
      roots.push(name);
      return {
        getDirectoryHandle: async () => ({ kind: "directory" }),
        getFileHandle: async () => ({}),
      };
    },
  };
  vi.stubGlobal("navigator", {
    locks: {},
    storage: { getDirectory: async () => root },
  });
  const mount = (restricted: boolean, connectedCacheId?: string, maxFilesystemBytes?: number) =>
    service<Promise<[unknown, string][]>>(
      createWasi(new AbortController().signal, {
        storageId: "studio",
        restricted,
        connectedCacheId,
        maxFilesystemBytes,
      }),
      "wasi:filesystem/preopens",
      "getDirectories",
    );
  expect(await mount(true)).toEqual([]);
  expect(await mount(true, "studio", 0)).toEqual([]);
  expect(roots).toEqual([]);
  for (const id of ["studio", "studio/game", "studio/other", "other/game"]) {
    expect((await mount(true, id)).map(([, path]) => path)).toEqual(["/cache"]);
  }
  expect(await mount(false)).toHaveLength(1);
  expect(new Set(roots).size).toBe(5);
  expect(roots[0]).toMatch(/^druid-connected-cache-v1-/);
  expect(roots[4]).toMatch(/^druid-wasi-v1-/);
  await mount(true, "studio/game");
  expect(roots[5]).toBe(roots[1]);
});
