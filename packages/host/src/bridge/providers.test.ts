import { afterEach, expect, it, vi } from "vitest";
import { prepareWasm } from "./component";
import { providerImports } from "./providers";
vi.mock("./component", () => ({ prepareWasm: vi.fn() }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});
const first = "00000000-0000-4000-8000-000000000001";
const second = "00000000-0000-4000-8000-000000000002";
const revision = "00000000-0000-4000-8000-000000000003";
const digest =
  "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const api = "druid:content/level-provider@0.1.0";
function fixture(allow = true, path: string[] = []) {
  const signal = new AbortController();
  vi.mocked(prepareWasm).mockResolvedValue({
    mode: "canvas",
    files: [],
    bytes: new Uint8Array(),
  });
  const confirm = vi.fn(async () => allow);
  const lookup = vi.fn(async (url: URL) => {
    const appId = url.pathname.split("/")[2]!;
    return Response.json({
      appId,
      name: "Level",
      revision,
      digest,
      wasmUrl: "/" + appId,
      bundleBaseUrl: "https://cdn.test/" + appId + "/",
      exports: [{ name: api, digest, methods: ["describe"] }],
    });
  });
  vi.stubGlobal("fetch", lookup);
  const live = new Set<string>();
  const bridge = providerImports(
    { providerBaseUrl: "https://test.invalid/apps/", confirm },
    path,
    signal.signal,
    (key, surface) => {
      if (!surface) {
        live.delete(key);
        return;
      }
      live.add(key);
      surface.ready({ invoke: async () => surface.provider.appId } as never);
    },
  );
  return { bridge, signal, confirm, lookup, live };
}
it("routes concurrent handles by instance, shares references and disposes with the parent", async () => {
  const { bridge, signal, live, confirm } = fixture();
  const [a, b] = await Promise.all(
    [first, second].map((id) => bridge.connectAt(id, revision, api, digest)),
  );
  expect(await bridge.describe(a!)).toBe(first);
  expect(await bridge.describe(b!)).toBe(second);
  expect(await bridge.connectAt(first, revision, api, digest)).toBe(a);
  expect(confirm).toHaveBeenCalledTimes(2);
  await bridge.release(a!);
  expect(await bridge.describe(a!)).toBe(first);
  await bridge.release(a!);
  await expect(bridge.describe(a!)).rejects.toBeDefined();
  expect(live.size).toBe(1);
  signal.abort();
  expect(live.size).toBe(0);
  await expect(bridge.describe(b!)).rejects.toBeDefined();
});
it("denies cycles, mismatched signatures, changed revisions and refused connections", async () => {
  const blocked = fixture(true, [first]);
  await expect(
    blocked.bridge.connectAt(first, revision, api, digest),
  ).rejects.toBeDefined();
  expect(blocked.lookup).not.toHaveBeenCalled();
  const { bridge, confirm } = fixture(false);
  await expect(
    bridge.connectAt(first, revision, api, "0".repeat(64)),
  ).rejects.toBeDefined();
  await expect(
    bridge.connectAt(first, second, api, digest),
  ).rejects.toBeDefined();
  expect(confirm).not.toHaveBeenCalled();
  await expect(
    bridge.connectAt(first, revision, api, digest),
  ).rejects.toContain("denied");
  expect(prepareWasm).not.toHaveBeenCalled();
});

it("confirms raw brush identity without mounting a Canvas or exposing execution", async () => {
  const { bridge, lookup, live, confirm } = fixture();
  const name = "druid:world-brush/provider@0.1.0";
  const meta = {
    appId: first,
    revision,
    digest,
    exports: [{ name, digest, methods: [] }],
  };
  lookup.mockImplementation(async () => Response.json(meta));
  const handle = await bridge.connectAt(first, "latest", name, digest);
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(live.size).toBe(0);
  expect(JSON.parse(await bridge.describe(handle))).toEqual({
    appId: first,
    revision,
    pin: digest,
  });
  await expect(
    bridge.processBatch(handle, new Uint8Array()),
  ).rejects.toBeTruthy();
  await bridge.release(handle);
  lookup
    .mockImplementationOnce(async () => Response.json(meta))
    .mockImplementationOnce(async () =>
      Response.json({ ...meta, revision: second }),
    );
  await expect(bridge.connectAt(first, "latest", name, digest)).rejects.toBe(
    "Provider changed",
  );
});
