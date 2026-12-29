import { expect, it, vi } from "vitest";
import { blo, bloImage } from "blo";
import {
  bindWorkerAvatars,
  createAvatarApi,
  usesLocalAvatars,
} from "./avatars";

vi.mock("blo", async (original) => {
  const actual = await original<typeof import("blo")>();
  return { blo: vi.fn(actual.blo), bloImage: vi.fn(actual.bloImage) };
});
const id = "12345678-1234-1234-abcd-0123456789ab";

it("keeps both WIT avatar results synchronous without proxying or changing getViewer", async () => {
  const api = createAvatarApi(() => {});
  const rpc = vi.fn(async (_id?: string) => ({ id }));
  const remote = { getAvatarUrl: rpc, getAvatarPixels: rpc, getViewer: rpc };
  expect(usesLocalAvatars(remote)).toBe(false);
  expect(usesLocalAvatars({ ...api, getViewer: rpc })).toBe(true);
  const controller = new AbortController();
  bindWorkerAvatars({ "druid:platform/api": remote }, controller.signal);
  expect(remote.getAvatarUrl(id)).toBe(api.getAvatarUrl(id));
  expect(remote.getAvatarPixels(id)).toEqual(api.getAvatarPixels(id));
  expect(rpc).not.toHaveBeenCalled();
  expect(await remote.getViewer()).toEqual({ id });
  controller.abort();
  expect(() => remote.getAvatarPixels(id)).toThrow();
});

it("returns transparent placeholders only for generation failures", () => {
  const api = createAvatarApi(() => {});
  const fail = () => {
    throw new Error("generator unavailable");
  };
  vi.mocked(blo).mockImplementationOnce(fail);
  vi.mocked(bloImage).mockImplementationOnce(fail);
  expect(api.getAvatarUrl(id)).toContain("data:image/svg+xml,");
  expect(api.getAvatarPixels(id)).toEqual({
    width: 64,
    height: 64,
    pixels: new Uint8Array(64 * 64 * 4),
  });
  expect(() => api.getAvatarUrl("invalid")).toThrow("Invalid avatar UUID");
});
