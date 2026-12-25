import { afterEach, expect, it, vi } from "vitest";
import { bluetoothBindings, createBluetoothImports } from "./bluetooth";
import { remoteOps, transport } from "./resource-api";
import { RpcPeer } from "../worker/rpc";
import type { RequestOptions } from "druid:browser/bluetooth";
const controllers: AbortController[] = [];
afterEach(() => {
  controllers.forEach((c) => c.abort());
  controllers.length = 0;
  vi.unstubAllGlobals();
});
const options: RequestOptions = {
  optionalServices: ["1826"],
  acceptAllDevices: true,
  filters: [],
  exclusionFilters: [],
  allowWrites: true,
};
function setup() {
  const controller = new AbortController();
  controllers.push(controller);
  const char = Object.assign(new EventTarget(), {
    uuid: "2ad2",
    properties: { read: true, write: true },
    value: new DataView(Uint8Array.of(9, 8, 7).buffer, 1, 1),
    readValue: vi.fn(async () => char.value),
    writeValueWithResponse: vi.fn(async () => {}),
    startNotifications: vi.fn(),
    stopNotifications: vi.fn(),
  });
  const service = {
    uuid: "00001826-0000-1000-8000-00805f9b34fb",
    getCharacteristics: vi.fn(async () => [char]),
  };
  const gatt = {
    connect: vi.fn(),
    disconnect: vi.fn(),
    getPrimaryServices: vi.fn(async () => [
      service,
      { ...service, uuid: "unapproved" },
    ]),
  };
  const device = Object.assign(new EventTarget(), {
    name: "Bike",
    id: "browser-id",
    gatt,
  });
  const bt = {
    requestDevice: vi.fn(async () => device),
    getDevices: async () => [device],
  };
  vi.stubGlobal("navigator", { bluetooth: bt });
  vi.stubGlobal("isSecureContext", true);
  const api = createBluetoothImports(controller.signal, {
    confirm: (p) => p.choose(),
  })["druid:browser/bluetooth"];
  return { api, controller, bt, char, gatt, device };
}
it.each([false, true])(
  "keeps binary notifications and structured errors across worker=%s",
  async (worker) => {
    const { api, controller, char, gatt } = setup();
    const { port1, port2 } = new MessageChannel();
    port1.start();
    port2.start();
    const ops = transport(api);
    new RpcPeer(port1, controller.signal, ([, method], args) =>
      (ops[method!] as Function)(...args),
    );
    const client = worker
      ? bluetoothBindings(
          remoteOps(
            new RpcPeer(port2, controller.signal, () => {}),
            "druid:browser/bluetooth",
          ),
        )
      : api;
    try {
      expect(await client.getDevices()).toEqual([]);
      const d = await client.requestDevice(options);
      expect(await d.id()).not.toBe("browser-id");
      await d.connect();
      await expect(d.getPrimaryService("180a")).rejects.toMatchObject({
        code: "permission-denied",
      });
      const services = await d.getPrimaryServices(undefined);
      expect(services).toHaveLength(1);
      const c = await services[0]!.getCharacteristic("2ad2");
      expect(Array.from(await c.readValue())).toEqual([8]);
      await c.startNotifications();
      const pending = d.receive();
      await expect(d.receive()).rejects.toMatchObject({ code: "busy" });
      char.dispatchEvent(new Event("characteristicvaluechanged"));
      const event = await pending;
      expect(
        event.tag === "value-changed" && Array.from(event.val.value),
      ).toEqual([8]);
      expect(event).toMatchObject({
        tag: "value-changed",
        val: { characteristicId: await c.id() },
      });
      await c.writeValueWithResponse(Uint8Array.of(5, 20));
      expect(char.writeValueWithResponse).toHaveBeenCalledOnce();
      await d.disconnect();
      expect(await d.receive()).toEqual({ tag: "disconnected" });
      await d.connect();
      await expect(c.readValue()).rejects.toMatchObject({
        code: "disconnected",
      });
      const fresh = await (
        await d.getPrimaryService("1826")
      ).getCharacteristic("2ad2");
      await expect(
        fresh.writeValueWithResponse(Uint8Array.of(7)),
      ).rejects.toMatchObject({ code: "permission-denied" });
      d[Symbol.dispose]();
      await vi.waitFor(() => expect(gatt.disconnect).toHaveBeenCalledTimes(2));
    } finally {
      controller.abort();
      port1.close();
      port2.close();
    }
  },
);
it("denies writes and competing ownership and releases waiting guests", async () => {
  const { api, controller, gatt } = setup();
  const d = await api.requestDevice({ ...options, allowWrites: false });
  await d.connect();
  const other = setup();
  expect(await other.api.getDevices()).toHaveLength(0);
  await expect(
    (await other.api.requestDevice(options)).connect(),
  ).rejects.toMatchObject({ code: "busy" });
  const c = await (await d.getPrimaryService("1826")).getCharacteristic("2ad2");
  await expect(
    c.writeValueWithoutResponse(Uint8Array.of(1)),
  ).rejects.toMatchObject({ code: "permission-denied" });
  const pending = d.receive();
  controller.abort();
  expect(await pending).toEqual({ tag: "disconnected" });
  expect(gatt.disconnect).toHaveBeenCalledOnce();
});
it("does not call requestDevice after denied consent", async () => {
  const { controller, bt } = setup();
  const api = createBluetoothImports(controller.signal, {
    confirm: async () => {},
  })["druid:browser/bluetooth"];
  await expect(api.requestDevice(options)).rejects.toMatchObject({
    code: "cancelled",
  });
  expect(bt.requestDevice).not.toHaveBeenCalled();
});
it("expires blocked operations and cancels queued writes", async () => {
  vi.useFakeTimers();
  try {
    const { api, char, gatt } = setup();
    const d = await api.requestDevice(options);
    await d.connect();
    const c = await (
      await d.getPrimaryService("1826")
    ).getCharacteristic("2ad2");
    char.readValue.mockImplementationOnce(() => new Promise(() => {}));
    const stalled = expect(c.readValue()).rejects.toMatchObject({
      code: "timeout",
    });
    const queued = expect(
      c.writeValueWithResponse(Uint8Array.of(1)),
    ).rejects.toMatchObject({ code: "disconnected" });
    await vi.advanceTimersByTimeAsync(15001);
    await Promise.all([stalled, queued]);
    expect(char.writeValueWithResponse).not.toHaveBeenCalled();
    expect(gatt.disconnect).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});
it("reports overflow and revokes access when the page is hidden", async () => {
  const { api, char, gatt } = setup();
  const d = await api.requestDevice(options);
  await d.connect();
  const c = await (await d.getPrimaryService("1826")).getCharacteristic("2ad2");
  await c.startNotifications();
  for (let i = 0; i < 257; i++)
    char.dispatchEvent(new Event("characteristicvaluechanged"));
  expect(await d.pollEvent()).toMatchObject({
    tag: "failure",
    val: { code: "overflow" },
  });
  window.dispatchEvent(new Event("pagehide"));
  expect(await d.pollEvent()).toMatchObject({ tag: "disconnected" });
  expect(gatt.disconnect).toHaveBeenCalledOnce();
  await expect(
    c.writeValueWithResponse(Uint8Array.of(1)),
  ).rejects.toMatchObject({ code: "disconnected" });
});
