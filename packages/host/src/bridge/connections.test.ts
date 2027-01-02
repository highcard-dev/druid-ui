import { expect, it, vi } from "vitest";
import { connections, connectionImports } from "./connections";
import { prepareWasm } from "./component";
vi.mock("./component", () => ({ prepareWasm: vi.fn() }));
const name = "demo:world/scene@1.0.0";
const provider = {
  appId: "app",
  name: "Test",
  revision: "one",
  wasmUrl: "/one",
  bundleBaseUrl: "/",
  digest: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
};
const contract = { name, digest: "abc", methods: ["read"] };
function session(allowed = true, maxProviderBytes?: number) {
  const signal = new AbortController();
  const discover = vi.fn(async () => [provider]);
  const invoke = vi.fn(async () => 42);
  const imports = connectionImports(
    { contracts: [contract], maxProviderBytes, discover, confirm: async () => allowed },
    signal.signal,
    (_, surface) => surface?.ready({ invoke } as never),
  );
  const api = imports[connections] as Record<
    string,
    (...args: string[]) => Promise<unknown>
  >;
  const read = imports["demo:world/scene"]!.read as () => Promise<number>;
  return { signal, discover, invoke, api, read };
}
it("binds only the discovered revision and cancels pending calls", async () => {
  vi.mocked(prepareWasm).mockResolvedValue({
    mode: "canvas",
    files: [],
    bytes: new Uint8Array(),
  });
  const { api, read, invoke } = session();
  await expect(read()).rejects.toBe("Disconnected");
  await api.connect!(name, "app");
  expect(await read()).toBe(42);
  expect(invoke).toHaveBeenCalledWith(name, "read", []);
  invoke.mockImplementation(() => new Promise(() => {}));
  const pending = read();
  await api.disconnect!(name);
  await expect(pending).rejects.toBe("Disconnected");
  await expect(read()).rejects.toBe("Disconnected");
});
it("denies missing imports, declined consent and stale revisions", async () => {
  const { api } = session(false);
  await expect(api.discover!("other")).rejects.toBe(
    "Interface is not imported",
  );
  await expect(api.connect!(name, "app")).rejects.toBe("Connection denied");
  const changed = session();
  changed.discover
    .mockResolvedValueOnce([provider])
    .mockResolvedValueOnce([{ ...provider, revision: "two" }]);
  await expect(changed.api.connect!(name, "app")).rejects.toBe(
    "Provider changed",
  );
});

it("rejects nested connections before mounting a provider", async () => {
  vi.mocked(prepareWasm).mockResolvedValue({
    mode: "canvas",
    files: [],
    bytes: new Uint8Array(),
    imports: [connections],
  });
  const { api } = session();
  await expect(api.connect!(name, "app")).rejects.toBe("Invalid provider");
});

it("uses the trusted provider budget and rejects invalid limits", async () => {
  vi.mocked(prepareWasm).mockResolvedValue({
    mode: "canvas", files: [], bytes: new Uint8Array(),
  });
  const limit = 64 * 1024 * 1024;
  await session(true, limit).api.connect!(name, "app");
  expect(prepareWasm).toHaveBeenLastCalledWith(
    provider.wasmUrl, expect.any(AbortSignal), undefined, {maxArtifactBytes: limit},
  );
  await expect(session(true, NaN).api.connect!(name, "app")).rejects.toBe("Invalid provider byte limit");
});
