import { expect, it, vi } from "vitest";
import { createAvatarApi, usesLocalAvatars } from "../avatars";
import { loadCanvasClient } from "../component";

vi.mock("../component", () => ({ loadCanvasClient: vi.fn(async () => ({})) }));

it("installs synchronous avatar imports at worker boot while forwarding viewer requests", async () => {
  const events = new EventTarget();
  const post = vi.fn();
  vi.useFakeTimers();
  vi.stubGlobal("postMessage", post);
  vi.stubGlobal("addEventListener", events.addEventListener.bind(events));
  try {
    await import("./execution.worker");
    const platform = { ...createAvatarApi(() => {}), getViewer: vi.fn() };
    const namespace = "druid:platform/api";
    events.dispatchEvent(
      new MessageEvent("message", {
        data: {
          kind: "boot",
          options: {},
          canvas: {},
          prepared: { mode: "canvas" },
          metrics: { backingWidth: 32, backingHeight: 32 },
          localAvatars: usesLocalAvatars(platform),
          remote: { [namespace]: Object.keys(platform) },
        },
      }),
    );
    expect(loadCanvasClient).toHaveBeenCalledOnce();
    const options = vi.mocked(loadCanvasClient).mock.calls[0]![2]!;
    const imports = options.additionalImports as Record<
      string,
      typeof platform
    >;
    const guest = imports[namespace]!;
    const id = "12345678-1234-1234-abcd-0123456789ab";
    post.mockClear();
    expect(guest.getAvatarUrl(id)).toEqual(platform.getAvatarUrl(id));
    expect(guest.getAvatarPixels(id)).toEqual(platform.getAvatarPixels(id));
    expect(post).not.toHaveBeenCalled();
    const viewer = guest.getViewer();
    const request = post.mock.calls[0]![0];
    expect(request.path).toEqual([namespace, "getViewer"]);
    events.dispatchEvent(
      new MessageEvent("message", {
        data: { rpc: request.rpc, id: request.id, result: { id } },
      }),
    );
    await expect(viewer).resolves.toEqual({ id });
  } finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
