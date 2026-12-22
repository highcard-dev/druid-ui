import { afterEach, expect, it, vi } from "vitest";
import { createBrowserInterop } from "./index";

const integrity = "sha256-" + "a".repeat(43) + "=";
const url = "https://cdn.test/pkg/42/font.ttf";
const get = { url: "druid-asset:///ui/font.ttf", method: "GET", headers: [] };
function setup() {
  const controller = new AbortController();
  const confirm = vi.fn(async (_url: string) => {
    throw Error("denied");
  });
  const fetcher = vi.fn(async () => new Response(new Uint8Array([5, 7])));
  vi.stubGlobal("fetch", fetcher);
  const request = createBrowserInterop(controller.signal, confirm, {
    packageAssets: { "ui/font.ttf": { url, integrity } },
  }).imports["druid:openui/http"].request;
  return { controller, request, confirm, fetcher };
}
afterEach(() => vi.unstubAllGlobals());

it("coalesces host-pinned downloads and isolates the cached bytes", async () => {
  const { controller, request, confirm, fetcher } = setup();
  const [first, second] = await Promise.all([request(get), request(get)]);
  first.body[0] = 0;
  expect([...second.body]).toEqual([5, 7]);
  expect([...(await request(get)).body]).toEqual([5, 7]);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith(
    url,
    expect.objectContaining({
      integrity,
      method: "GET",
      credentials: "omit",
      redirect: "error",
      mode: "cors",
      signal: controller.signal,
    }),
  );
  expect(confirm).not.toHaveBeenCalled();
  controller.abort();
  await expect(async () => request(get)).rejects.toMatch(/abort/i);
});
it("requires approval for every direct network request, even a manifest URL", async () => {
  const { request, confirm, fetcher } = setup();
  for (const target of [url, url, "https://other.test/asset"]) {
    await expect(request({ ...get, url: target })).rejects.toBe("denied");
  }
  expect(confirm).toHaveBeenCalledTimes(3);
  expect(fetcher).not.toHaveBeenCalled();
});
it("rejects unknown paths, headers, bodies and writes without network access", async () => {
  const { request, confirm, fetcher } = setup();
  for (const name of [
    "unknown",
    "ui/../ui/font.ttf",
    "ui/font.ttf?x",
    "ui%2ffont.ttf",
    "__proto__",
    "/ui/font.ttf",
  ]) {
    await expect(
      request({ ...get, url: "druid-asset:///" + name }),
    ).rejects.toBe("Unknown package asset");
  }
  await expect(request({ ...get, headers: [["x-test", "x"]] })).rejects.toBe(
    "Package assets require a plain GET",
  );
  await expect(request({ ...get, body: new Uint8Array(0) })).rejects.toBe(
    "Package assets require a plain GET",
  );
  await expect(request({ ...get, method: "POST" })).rejects.toBe(
    "Package assets require a plain GET",
  );
  expect(fetcher).not.toHaveBeenCalled();
  expect(confirm).not.toHaveBeenCalled();
});
it("drops failed reads so a later request retries", async () => {
  const { request, fetcher } = setup();
  fetcher.mockRejectedValueOnce(Error("integrity failure"));
  await expect(request(get)).rejects.toBe("integrity failure");
  expect((await request(get)).status).toBe(200);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("rejects unsafe package descriptors before fetching", async () => {
  const { fetcher, confirm } = setup();
  for (const entry of [
    { url, integrity: "" },
    { url: "data:text/plain,test", integrity },
    { url: "https://user@assets.test/file", integrity },
  ]) {
    const api = createBrowserInterop(new AbortController().signal, confirm, {
      packageAssets: { "ui/font.ttf": entry },
    });
    await expect(api.imports["druid:openui/http"].request(get)).rejects.toBe(
      "Invalid package asset descriptor",
    );
  }
  expect(fetcher).not.toHaveBeenCalled();
  expect(confirm).not.toHaveBeenCalled();
});
