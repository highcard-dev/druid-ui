import { afterEach, expect, it, vi } from "vitest";
import {
  bluetoothBindings,
  createBluetoothImports,
  forgetBluetoothDevices,
  hasRememberedBluetoothDevices,
} from "./bluetooth";
import { remoteOps, transport } from "./resource-api";
import { RpcPeer } from "../worker/rpc";
import type { RequestOptions } from "druid:browser/bluetooth";
const controllers: AbortController[] = [];
afterEach(() => {
  controllers.forEach((c) => c.abort());
  controllers.length = 0;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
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
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    setItem: (key: string, value: string) => storage.set(key, value),
    getItem: (key: string) => storage.get(key) ?? null,
    removeItem: (key: string) => storage.delete(key),
  });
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

const scope = "viewer:app";
function session(
  rememberScope = scope,
  persist = true,
  onRememberError = vi.fn(),
) {
  const controller = new AbortController();
  controllers.push(controller);
  const api = createBluetoothImports(controller.signal, {
    rememberScope,
    onRememberError,
    confirm: (p) => p.choose(persist),
  })["druid:browser/bluetooth"];
  return { api, controller };
}
it("scopes persistent permissions to viewer and app, with stable aliases, service and write limits", async () => {
  const { char, bt, gatt } = setup();
  const first = session();
  const alias = await (await first.api.requestDevice(options)).id();
  expect(hasRememberedBluetoothDevices(scope)).toBe(true);
  first.controller.abort();
  expect(await session("viewer:other").api.getDevices()).toEqual([]);
  expect(await session("other:app").api.getDevices()).toEqual([]);
  const second = session();
  const devices = await second.api.getDevices();
  expect(devices).toHaveLength(1);
  expect(bt.requestDevice).toHaveBeenCalledOnce();
  const d = devices[0]!;
  expect(await d.id()).toEqual(alias);
  await d.connect();
  expect(await second.api.getDevices()).toEqual([]);
  expect(gatt.disconnect).not.toHaveBeenCalled();
  await expect(d.getPrimaryService("180a")).rejects.toMatchObject({
    code: "permission-denied",
  });
  const c = await (await d.getPrimaryService("1826")).getCharacteristic("2ad2");
  expect((await c.properties()).write).toBe(true);
  await c.writeValueWithResponse(Uint8Array.of(7));
  expect(char.writeValueWithResponse).toHaveBeenCalledOnce();
  expect(forgetBluetoothDevices(scope)).toBe(true);
  expect(gatt.disconnect).toHaveBeenCalledOnce();
  expect(await second.api.getDevices()).toEqual([]);
  await expect(d.connect()).rejects.toMatchObject({ code: "disconnected" });
  expect(hasRememberedBluetoothDevices(scope)).toBe(false);
  expect(await session().api.getDevices()).toEqual([]);
});
it("never restores writes for read-only permission and allows opting out at re-pair", async () => {
  setup();
  const first = session();
  await first.api.requestDevice({ ...options, allowWrites: false });
  first.controller.abort();
  const second = session(scope, false);
  const d = (await second.api.getDevices())[0]!;
  await d.connect();
  const c = await (await d.getPrimaryService("1826")).getCharacteristic("2ad2");
  expect((await c.properties()).write).toBe(false);
  await expect(
    c.writeValueWithResponse(Uint8Array.of(1)),
  ).rejects.toMatchObject({ code: "permission-denied" });
  await d.disconnect();
  await second.api.requestDevice(options);
  const oneTime = (await second.api.getDevices())[0]!;
  await oneTime.connect();
  expect(
    (
      await (
        await (
          await oneTime.getPrimaryService("1826")
        ).getCharacteristic("2ad2")
      ).properties()
    ).write,
  ).toBe(false);
  second.controller.abort();
  expect(await session().api.getDevices()).toEqual([]);
});
it("prunes permissions revoked by the browser without exposing foreign hardware", async () => {
  const { bt, device } = setup();
  const first = session();
  await first.api.requestDevice(options);
  first.controller.abort();
  bt.getDevices = async () => [Object.assign(device, { id: "other" })];
  expect(await session().api.getDevices()).toEqual([]);
  expect(hasRememberedBluetoothDevices(scope)).toBe(false);
});
it("continues manual pairing without localStorage or getDevices", async () => {
  const { bt } = setup();
  const set = vi.spyOn(localStorage, "setItem").mockImplementation(() => {
    throw Error("blocked");
  });
  await session().api.requestDevice(options);
  set.mockRestore();
  expect(hasRememberedBluetoothDevices(scope)).toBe(false);
  Reflect.deleteProperty(bt, "getDevices");
  await session().api.requestDevice(options);
  expect(bt.requestDevice).toHaveBeenCalledTimes(2);
  expect(hasRememberedBluetoothDevices(scope)).toBe(false);
});
it("reports a failed save and preserves the manual connection", async () => {
  const { gatt } = setup();
  const onError = vi.fn();
  const set = localStorage.setItem;
  vi.spyOn(localStorage, "setItem").mockImplementation(function (
    this: Storage,
    key,
    value,
  ) {
    if (key === "druid.bluetooth.v1:" + scope) throw Error("quota");
    return set.call(this, key, value);
  });
  const d = await session(scope, true, onError).api.requestDevice(options);
  await d.connect();
  expect(gatt.connect).toHaveBeenCalledOnce();
  expect(onError).toHaveBeenCalledOnce();
  expect(hasRememberedBluetoothDevices(scope)).toBe(false);
});
it("does not restore forgotten access from a pending chooser or delayed device list", async () => {
  const { bt, device } = setup();
  const s = session();
  await s.api.requestDevice(options);
  const pending = Promise.withResolvers<typeof device>();
  bt.requestDevice.mockImplementationOnce(() => pending.promise);
  const choice = s.api.requestDevice(options);
  const listing = s.api.getDevices();
  forgetBluetoothDevices(scope);
  pending.resolve(device);
  await expect(choice).rejects.toMatchObject({ code: "cancelled" });
  await expect(listing).rejects.toMatchObject({ code: "cancelled" });
  expect(hasRememberedBluetoothDevices(scope)).toBe(false);
});
it("keeps a device paired while a slow enumeration is pending", async () => {
  const { bt, device } = setup();
  const s = session();
  const pending = Promise.withResolvers<(typeof device)[]>();
  bt.getDevices = () => pending.promise;
  const listing = s.api.getDevices();
  await s.api.requestDevice(options);
  pending.resolve([]);
  expect(await listing).toEqual([]);
  expect(hasRememberedBluetoothDevices(scope)).toBe(true);
});
