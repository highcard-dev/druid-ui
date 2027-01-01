import { afterEach, expect, it, vi } from "vitest";
import { createBrowserInterop } from "./index";

const bundleBaseUrl = "https://cdn.test/pkg/42/";
const url = "https://cdn.test/pkg/42/ui/font.ttf";
const get = { url: "druid-asset:///ui/font.ttf", method: "GET", headers: [] };
function setup() {
  const controller = new AbortController();
  const confirm = vi.fn(async (_url: string) => {
    throw Error("denied");
  });
  const fetcher = vi.fn(async () => new Response(new Uint8Array([5, 7])));
  vi.stubGlobal("fetch", fetcher);
  const request = createBrowserInterop(controller.signal, confirm, {
    bundleBaseUrl,
  }).imports["druid:openui/http"].request;
  return { controller, request, confirm, fetcher };
}
afterEach(() => vi.unstubAllGlobals());

it("coalesces bundle-relative downloads and isolates the cached bytes", async () => {
  const { controller, request, confirm, fetcher } = setup();
  const [first, second] = await Promise.all([request(get), request(get)]);
  first.body[0] = 0;
  expect([...second.body]).toEqual([5, 7]);
  expect([...(await request(get)).body]).toEqual([5, 7]);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith(
    url,
    expect.objectContaining({
      referrerPolicy: "no-referrer",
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
it("requires approval for every direct network request, even a bundle URL", async () => {
  const { request, confirm, fetcher } = setup();
  for (const target of [url, url, "https://other.test/asset"]) {
    await expect(request({ ...get, url: target })).rejects.toBe("denied");
  }
  expect(confirm).toHaveBeenCalledTimes(3);
  expect(fetcher).not.toHaveBeenCalled();
});
it("rejects invalid paths, headers, bodies and writes without network access", async () => {
  const { request, confirm, fetcher } = setup();
  for (const name of [
    "",
    ".",
    "..",
    "a//b",
    "a/./b",
    "%2e%2e/x",
    "a\\b",
    "a#b",
    "a /b",
    "é".repeat(257),
    "ui/../ui/font.ttf",
    "ui/font.ttf?x",
    "ui%2ffont.ttf",
    "https://other.test/x",
    "//other.test/x",
    "/ui/font.ttf",
  ]) {
    await expect(
      request({ ...get, url: "druid-asset:///" + name }),
    ).rejects.toBe("Invalid package asset path");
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
  fetcher.mockResolvedValueOnce(new Response(null, { status: 404 }));
  await expect(request(get)).rejects.toBe("Package asset failed (404)");
  expect((await request(get)).status).toBe(200);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("encodes nested Core paths without changing the publication", async () => {
  const { request, fetcher } = setup();
  await request({ ...get, url: "druid-asset:///textures/über game+1.png" });
  expect(fetcher).toHaveBeenCalledWith(
    bundleBaseUrl + "textures/%C3%BCber%20game%2B1.png",
    expect.anything(),
  );
});

it("requires a trusted directory before fetching", async () => {
  const { fetcher, confirm } = setup();
  for (const base of [
    undefined,
    "data:text/plain,test",
    "https://user@assets.test/",
    "https://assets.test/file",
    "https://assets.test/?key",
    "https://assets.test/#fragment",
  ]) {
    const api = createBrowserInterop(
      new AbortController().signal,
      confirm,
      base ? { bundleBaseUrl: base } : {},
    );
    await expect(api.imports["druid:openui/http"].request(get)).rejects.toMatch(
      /package asset/i,
    );
  }
  expect(fetcher).not.toHaveBeenCalled();
  expect(confirm).not.toHaveBeenCalled();
});

it("reads exact pack slices without retaining them or touching the whole-file cache", async () => {
  const { request, fetcher, confirm } = setup();
  const part = {
    ...get,
    headers: [["Range", "bytes=3-4"]] as [string, string][],
  };
  const response = () =>
    new Response(new Uint8Array([3, 4]), {
      status: 206,
      headers: { "content-length": "2", "content-range": "bytes 3-4/10" },
    });
  fetcher.mockResolvedValueOnce(response()).mockResolvedValueOnce(response());
  expect(await request(part)).toMatchObject({
    status: 206,
    body: new Uint8Array([3, 4]),
  });
  await request(part);
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(fetcher).toHaveBeenCalledWith(
    url,
    expect.objectContaining({
      headers: { Range: "bytes=3-4" },
      credentials: "omit",
      redirect: "error",
    }),
  );
  expect([...(await request(get)).body]).toEqual([5, 7]);
  expect(confirm).not.toHaveBeenCalled();
});
it("fails closed on ignored, truncated, shifted and oversized ranges", async () => {
  const { request, fetcher } = setup();
  const read = (range: string) =>
    request({ ...get, headers: [["Range", range]] });
  for (const range of [
    "bytes=-2",
    "bytes=1-",
    "bytes=4-1",
    "bytes=0-15728640",
    "bytes=0-1,4-5",
  ])
    await expect(read(range)).rejects.toBe("Invalid package asset range");
  expect(fetcher).not.toHaveBeenCalled();
  await expect(read("bytes=1-2")).rejects.toBe(
    "Package asset range unavailable",
  );
  fetcher.mockResolvedValueOnce(
    new Response(new Uint8Array([1, 2]), {
      status: 206,
      headers: { "content-length": "2", "content-range": "bytes 2-3/4" },
    }),
  );
  await expect(read("bytes=1-2")).rejects.toBe(
    "Package asset range unavailable",
  );
  fetcher.mockResolvedValueOnce(
    new Response(new Uint8Array([1]), {
      status: 206,
      headers: { "content-length": "2" },
    }),
  );
  await expect(read("bytes=1-2")).rejects.toBe("Invalid package asset length");
});
