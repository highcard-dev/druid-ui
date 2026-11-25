import { beforeEach, expect, it, vi } from "vitest";
import { CanvasPreparationCache } from "./preparation-cache";
import { prepareWasm } from "./component";
vi.mock("./component", () => ({ prepareWasm: vi.fn() }));
beforeEach(() => {
  vi.mocked(prepareWasm).mockReset();
  vi.mocked(prepareWasm).mockResolvedValue({
    mode: "canvas",
    bytes: new Uint8Array(16),
    files: [],
  });
});

it("reuses preparation, evicts by bytes and invalidates explicit reloads", async () => {
  const cache = new CanvasPreparationCache(undefined, 20);
  const signal = new AbortController().signal;
  await cache.load("a", signal);
  await cache.load("a", signal);
  expect(prepareWasm).toHaveBeenCalledTimes(1);
  await cache.load("b", signal);
  await cache.load("a", signal);
  expect(prepareWasm).toHaveBeenCalledTimes(3);
  cache.invalidate("a");
  await cache.load("a", signal);
  expect(prepareWasm).toHaveBeenCalledTimes(4);
  cache.dispose();
});

it("cancels shared work only after every consumer leaves and recovers after failures", async () => {
  let resolve!: (value: Awaited<ReturnType<typeof prepareWasm>>) => void;
  vi.mocked(prepareWasm).mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const cache = new CanvasPreparationCache();
  const first = new AbortController(),
    second = new AbortController();
  const a = cache.load("game", first.signal),
    b = cache.load("game", second.signal);
  const cancelled = expect(a).rejects.toBeDefined();
  first.abort();
  await cancelled;
  expect(vi.mocked(prepareWasm).mock.calls[0]![1].aborted).toBe(false);
  resolve({ mode: "canvas", bytes: new Uint8Array(16), files: [] });
  await b;
  cache.invalidate("game");
  vi.mocked(prepareWasm).mockRejectedValueOnce(new Error("bad fetch"));
  await expect(cache.load("game", second.signal)).rejects.toThrow("bad fetch");
  await cache.load("game", second.signal);
  cache.dispose();
});
