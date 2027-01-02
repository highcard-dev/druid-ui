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
const api = "reports:table/printer@2.0.0";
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
      name: "Reports",
      revision,
      digest,
      wasmUrl: "/" + appId,
      bundleBaseUrl: "https://cdn.test/" + appId + "/",
      exports: [{ name: api, digest, methods: ["print"] }],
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
    [first, second].map((id) =>
      bridge.connectAt(id, revision, api, digest, "canvas"),
    ),
  );
  expect(await bridge.invoke(a!, "print", [])).toEqual({
    tag: "text",
    val: first,
  });
  expect(await bridge.invoke(b!, "print", [])).toEqual({
    tag: "text",
    val: second,
  });
  expect(await bridge.connectAt(first, revision, api, digest, "canvas")).toBe(
    a,
  );
  expect(confirm).toHaveBeenCalledTimes(2);
  await bridge.release(a!);
  expect(await bridge.invoke(a!, "print", [])).toEqual({
    tag: "text",
    val: first,
  });
  await bridge.release(a!);
  await expect(bridge.invoke(a!, "print", [])).rejects.toBeDefined();
  expect(live.size).toBe(1);
  signal.abort();
  expect(live.size).toBe(0);
  await expect(bridge.invoke(b!, "print", [])).rejects.toBeDefined();
});
it("denies cycles, mismatched signatures, changed revisions and refused connections", async () => {
  const blocked = fixture(true, [first]);
  await expect(
    blocked.bridge.connectAt(first, revision, api, digest, "canvas"),
  ).rejects.toBeDefined();
  expect(blocked.lookup).not.toHaveBeenCalled();
  const { bridge, confirm } = fixture(false);
  await expect(
    bridge.connectAt(first, revision, api, "0".repeat(64), "canvas"),
  ).rejects.toBeDefined();
  await expect(
    bridge.connectAt(first, second, api, digest, "canvas"),
  ).rejects.toBeDefined();
  expect(confirm).not.toHaveBeenCalled();
  await expect(
    bridge.connectAt(first, revision, api, digest, "canvas"),
  ).rejects.toContain("denied");
  expect(prepareWasm).not.toHaveBeenCalled();
});

it("confirms arbitrary artifact identity without mounting a Canvas or exposing execution", async () => {
  const { bridge, lookup, live, confirm } = fixture();
  const name = "accounting:invoice/exporter@2.4.0";
  const meta = {
    appId: first,
    revision,
    digest,
    exports: [{ name, digest, methods: [] }],
  };
  lookup.mockImplementation(async () => Response.json(meta));
  const handle = await bridge.connectAt(
    first,
    "latest",
    name,
    digest,
    "artifact",
  );
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(live.size).toBe(0);
  expect(await bridge.inspect(handle)).toEqual({
    appId: first,
    revision,
    digest,
  });
  await expect(bridge.invoke(handle, "export", [])).rejects.toBeTruthy();
  await bridge.release(handle);
  lookup
    .mockImplementationOnce(async () => Response.json(meta))
    .mockImplementationOnce(async () =>
      Response.json({ ...meta, revision: second }),
    );
  await expect(
    bridge.connectAt(first, "latest", name, digest, "artifact"),
  ).rejects.toBe("Provider changed");
});

it("forwards only inspected methods and bounds payloads", async () => {
  const { bridge } = fixture();
  const id = await bridge.connectAt(first, "latest", api, digest, "canvas");
  expect(await bridge.inspect(id)).toEqual({ appId: first, revision, digest });
  await expect(bridge.invoke(id, "toString", [])).rejects.toBeTruthy();
  await expect(bridge.invoke(id, "notPublished", [])).rejects.toBeTruthy();
  await expect(
    bridge.invoke(id, "print", [
      { tag: "bytes", val: new Uint8Array(1048577) },
    ]),
  ).rejects.toContain("limit");
  await bridge.release(id);
  await expect(bridge.inspect(id)).rejects.toBeTruthy();
});
