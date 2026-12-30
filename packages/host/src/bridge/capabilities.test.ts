import { expect, it, vi } from "vitest";
import {
  defineCapabilities,
  instanceImports,
  denyAccess,
} from "./capabilities";
import { createBrowserInterop } from "./browser";
import { createBluetoothImports } from "./browser/bluetooth";
import { createWebSocketImports } from "./browser/websocket";

it("resolves only registered denials for each connected instance", () => {
  const grant = vi.fn(() => ({ secret: () => "parent" }));
  const denied = vi.fn((signal: AbortSignal) => ({
    read: () => signal.aborted,
  }));
  const source = defineCapabilities({
    "test:app/known": { provide: grant, denied },
    "test:app/new": { provide: grant },
  });
  const a = new AbortController();
  const b = new AbortController();
  const connected = instanceImports(source, "connected");
  if (typeof connected !== "function")
    throw Error("Missing registered capabilities");
  const one = connected(a.signal);
  const two = connected(b.signal);
  expect(Object.keys(one)).toEqual(["test:app/known"]);
  expect(grant).not.toHaveBeenCalled();
  expect(denied).toHaveBeenNthCalledWith(1, a.signal);
  expect(denied).toHaveBeenNthCalledWith(2, b.signal);
  expect(one["test:app/known"]).not.toBe(two["test:app/known"]);
  a.abort();
  expect(() => connected(a.signal)).toThrow();
  expect(instanceImports(source, "standalone")).toBe(source);
  expect(Object.keys(source(b.signal))).toEqual([
    "test:app/known",
    "test:app/new",
  ]);
  expect(instanceImports(() => one, "connected")).toBeUndefined();
  expect(instanceImports(one, "connected")).toBeUndefined();
});

it("denies external I/O before prompting or opening devices", async () => {
  const signal = new AbortController().signal;
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValue(Error("Unexpected request"));
  try {
    const { imports } = createBrowserInterop(signal, denyAccess, {
      restricted: true,
    });
    await expect(
      imports["druid:openui/http"].request({
        url: "https://example.test",
        method: "GET",
        headers: [],
      }),
    ).rejects.toBe("Access denied");
    await expect(
      imports["druid:openui/media-devices"].enumerateDevices(),
    ).rejects.toBe("Access denied");
    await expect(
      imports["druid:openui/webrtc"].createPeerConnection(),
    ).rejects.toBe("Peer permission denied");
    expect(() =>
      imports["druid:openui/video"].open(
        "v",
        "https://example.test",
        true,
        false,
      ),
    ).toThrow();
    const socket = createWebSocketImports(signal, denyAccess)[
      "druid:browser/websocket"
    ];
    await expect(socket.connect("wss://example.test", [])).rejects.toBe(
      "Access denied",
    );
    const bluetooth = createBluetoothImports(signal, null)[
      "druid:browser/bluetooth"
    ];
    expect(await bluetooth.getDevices()).toEqual([]);
    expect((await bluetooth.getAvailability()).supported).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    vi.restoreAllMocks();
  }
});
