import {
  Lease,
  expose,
  localOps,
  type Operations,
  type ResourceImports,
} from "./resource-api";
import { Resources } from "./resources";
import type {
  BluetoothError,
  DeviceEvent,
  DeviceFilter,
  RequestOptions,
  ErrorCode,
} from "druid:browser/bluetooth";

type Api = typeof import("druid:browser/bluetooth");
type Char = BluetoothRemoteGATTCharacteristic;
type Desc = BluetoothRemoteGATTDescriptor;
type Service = BluetoothRemoteGATTService;

export interface BluetoothPermission {
  writes: boolean;
  services: string[];
  canRemember: boolean;
  /** Call synchronously from the confirmation button to retain user activation. */
  choose: (remember?: boolean) => Promise<void>;
}
export interface BluetoothOptions {
  /** Stable authenticated viewer and app identity supplied only by the trusted host. */
  rememberScope?: string;
  onRememberError?: () => void;
  confirm: (permission: BluetoothPermission) => Promise<void>;
  onConnection?: (
    name: string,
    writes: boolean,
    disconnect: () => void,
  ) => () => void;
}

const owners = new Map<string, Link>();
function fail(code: ErrorCode, message: string): never {
  throw { code, message };
}
function error(e: unknown): BluetoothError {
  if (
    e &&
    typeof e === "object" &&
    "code" in e &&
    typeof e.code === "string" &&
    "message" in e
  )
    return e as BluetoothError;
  const codes: Record<string, ErrorCode> = {
    NotFoundError: "not-found",
    SecurityError: "permission-denied",
    NotAllowedError: "permission-denied",
    NotSupportedError: "not-supported",
    AbortError: "cancelled",
    NetworkError: "disconnected",
    InvalidStateError: "invalid-state",
    TypeError: "invalid-argument",
    TimeoutError: "timeout",
  };
  return e instanceof Error
    ? { code: codes[e.name] ?? "operation-failed", message: e.message }
    : { code: "operation-failed", message: String(e) };
}
function uuid(value: string) {
  const v = value.toLowerCase();
  if (/^(?:[\da-f]{4}|[\da-f]{8})$/.test(v))
    return v.padStart(8, "0") + "-0000-1000-8000-00805f9b34fb";
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(v))
    fail("invalid-argument", "Invalid Bluetooth UUID");
  return v;
}
interface SavedDevice {
  id: string;
  alias: string;
  writes: boolean;
  services: string[];
}

const storageKey = (scope: string) => "druid.bluetooth.v1:" + scope;
const resetEvent = "druid:bluetooth-forgotten";

function readSaved(scope?: string): SavedDevice[] {
  if (!scope) return [];
  try {
    const rows = JSON.parse(localStorage.getItem(storageKey(scope)) ?? "[]");
    if (Array.isArray(rows))
      return rows.filter(
        (row) =>
          typeof row?.id === "string" &&
          row.id &&
          typeof row.alias === "string" &&
          /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(row.alias) &&
          typeof row.writes === "boolean" &&
          Array.isArray(row.services) &&
          row.services.every(
            (v: unknown) => typeof v === "string" && uuid(v) === v,
          ),
      );
  } catch {
    // Storage may be disabled or corrupted. Only a fresh chooser may grant access.
  }
  return [];
}

export function hasRememberedBluetoothDevices(scope: string): boolean {
  return readSaved(scope).length > 0;
}

function store(scope: string, rows: SavedDevice[]) {
  try {
    const key = storageKey(scope);
    const value = rows.length ? JSON.stringify(rows) : null;
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
    return localStorage.getItem(key) === value;
  } catch {
    return false;
  }
}

/** Revoke this app's access without removing other apps' browser permissions. */
export function forgetBluetoothDevices(scope: string): boolean {
  if (!scope) return false;
  const removed = store(scope, []);
  window.dispatchEvent(new CustomEvent(resetEvent, { detail: scope }));
  return removed;
}

function canRemember(scope?: string) {
  if (!scope || !navigator.bluetooth?.getDevices) return false;
  try {
    const probe = storageKey(scope) + ".probe." + crypto.randomUUID();
    localStorage.setItem(probe, "1");
    const ok = localStorage.getItem(probe) === "1";
    localStorage.removeItem(probe);
    return ok;
  } catch {
    return false;
  }
}

function filter(f: DeviceFilter) {
  return {
    name: f.name,
    namePrefix: f.namePrefix,
    services: f.services.length ? f.services.map(uuid) : undefined,
    manufacturerData: f.manufacturerData.length
      ? f.manufacturerData
      : undefined,
    serviceData: f.serviceData.length
      ? f.serviceData.map((x) => ({ ...x, service: uuid(x.service) }))
      : undefined,
  };
}
function bytes(v: DataView) {
  return new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice();
}

class Link {
  generation = 0;
  active = false;
  disposed = false;
  private tail = Promise.resolve();
  private queued = 0;
  private events: DeviceEvent[] = [];
  private waiter?: (event: DeviceEvent) => void;
  private hide?: () => void;
  private subscriptions = new Map<number, () => void>();
  constructor(
    readonly raw: BluetoothDevice,
    readonly alias: string,
    readonly services: Set<string>,
    public writes: boolean,
    private options: BluetoothOptions,
  ) {
    raw.addEventListener("gattserverdisconnected", this.lost);
  }
  private emit(event: DeviceEvent) {
    const waiting = this.waiter;
    this.waiter = undefined;
    if (waiting) waiting(event);
    else if (this.events.length >= 256)
      this.events = [
        {
          tag: "failure",
          val: { code: "overflow", message: "Notification queue overflow" },
        },
      ];
    else this.events.push(event);
  }
  next(wait: boolean) {
    if (this.waiter) fail("busy", "A receive is already pending");
    if (this.events.length) return this.events.shift();
    if (!this.active) fail("disconnected", "Device disconnected");
    if (wait)
      return new Promise<DeviceEvent>((resolve) => {
        this.waiter = resolve;
      });
    return undefined;
  }
  run<T>(fn: () => Promise<T>) {
    if (this.queued >= 128)
      fail("busy", "Too many outstanding Bluetooth operations");
    this.queued++;
    const generation = this.generation;
    const task = this.tail
      .then(async () => {
        this.check(generation);
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          const deadline = new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              if (this.generation === generation) this.disconnect();
              reject({ code: "timeout", message: "GATT operation timed out" });
            }, 15000);
          });
          const result = await Promise.race([fn(), deadline]);
          this.check(generation);
          return result;
        } finally {
          clearTimeout(timer);
        }
      })
      .finally(() => {
        this.queued--;
      });
    this.tail = task.then(
      () => {},
      () => {},
    );
    return task;
  }
  check(generation: number) {
    if (this.disposed || this.generation !== generation)
      fail("disconnected", "Expired Bluetooth handle");
  }
  async connect() {
    const gatt = this.raw.gatt;
    if (!gatt) fail("unavailable", "GATT unavailable");
    if (this.active) return;
    if (owners.has(this.raw.id)) fail("busy", "Device already in use");
    owners.set(this.raw.id, this);
    const gen = this.generation;
    try {
      await gatt.connect();
      this.check(gen);
      this.active = true;
      this.events = [];
      this.hide = this.options.onConnection?.(
        this.raw.name ?? "Bluetooth",
        this.writes,
        () => this.shutdown(),
      );
    } catch (e) {
      if (owners.get(this.raw.id) === this) this.disconnect();
      else if (!owners.has(this.raw.id)) gatt.disconnect();
      throw e;
    }
  }
  private lost = () => {
    if (owners.get(this.raw.id) !== this) return;
    owners.delete(this.raw.id);
    this.generation++;
    this.active = false;
    this.writes = false;
    this.hide?.();
    this.hide = undefined;
    for (const release of this.subscriptions.values()) release();
    this.events = [];
    this.emit({ tag: "disconnected" });
  };
  disconnect() {
    if (owners.get(this.raw.id) !== this) return;
    this.lost();
    this.raw.gatt?.disconnect();
  }
  shutdown() {
    this.disposed = true;
    this.disconnect();
    this.raw.removeEventListener("gattserverdisconnected", this.lost);
  }
  async subscribe(id: number, c: Char) {
    if (this.subscriptions.has(id)) return;
    const handler = () => {
      if (c.value)
        this.emit({
          tag: "value-changed",
          val: {
            characteristicId: id,
            timestampMs: performance.now(),
            value: bytes(c.value),
          },
        });
    };
    c.addEventListener("characteristicvaluechanged", handler);
    this.subscriptions.set(id, () => {
      c.removeEventListener("characteristicvaluechanged", handler);
      this.subscriptions.delete(id);
    });
    try {
      await c.startNotifications();
    } catch (e) {
      this.subscriptions.get(id)?.();
      throw e;
    }
  }
  async stop(id: number, c: Char) {
    if (!this.subscriptions.has(id)) return;
    this.subscriptions.get(id)?.();
    if (this.active) await c.stopNotifications();
  }
}

type Child<T> = { link: Link; generation: number; raw: T };
function operations(signal: AbortSignal, options: BluetoothOptions | null) {
  const resources = new Resources(signal);
  const links = new Set<Link>();
  const scope = options?.rememberScope;
  const grants = new Map<string, SavedDevice>();
  let epoch = 0;
  if (scope) {
    const reset = () => {
      epoch++;
      grants.clear();
      for (const link of links) link.shutdown();
    };
    window.addEventListener(
      resetEvent,
      (e) => {
        if ((e as CustomEvent).detail === scope) reset();
      },
      { signal },
    );
    window.addEventListener(
      "storage",
      (e) => {
        if (
          e.key === null ||
          (e.key === storageKey(scope) && e.newValue === null)
        )
          reset();
      },
      { signal },
    );
  }
  const device = (id: number) => resources.get<Link>(id, "device");
  const child = <T>(id: number, kind: string) => {
    const x = resources.get<Child<T>>(id, kind);
    x.link.check(x.generation);
    return x;
  };
  function add(link: Link, kind: string, raw: Service | Char | Desc) {
    const generation = link.generation;
    let id: number;
    id = resources.add(kind, { link, generation, raw }, () => {
      if (kind === "char" && link.active && link.generation === generation)
        void Promise.resolve()
          .then(() => link.run(() => link.stop(id, raw as Char)))
          .catch(() => {});
    });
    return id;
  }
  function grant(raw: BluetoothDevice, row: SavedDevice) {
    if (!options) fail("permission-denied", "Access denied");
    signal.throwIfAborted();
    const link = new Link(
      raw,
      row.alias,
      new Set(row.services),
      row.writes,
      options,
    );
    links.add(link);
    return resources.add("device", link, () => {
      links.delete(link);
      link.shutdown();
    });
  }
  function suspend() {
    epoch++;
    for (const link of links) if (link.writes) link.shutdown();
  }
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.hidden) suspend();
    },
    { signal },
  );
  window.addEventListener("pagehide", suspend, { signal });
  function requireWrite(link: Link) {
    if (!link.writes || document.hidden)
      fail("permission-denied", "Select the device again to authorize writes");
  }
  let choosing = false;
  return {
    async availability() {
      if (!options) return { supported: false, secureContext: false };
      const bt = navigator.bluetooth;
      return {
        supported: !!bt,
        secureContext: window.isSecureContext === true,
        adapterAvailable: await bt?.getAvailability?.().catch(() => undefined),
      };
    },
    async request(o: RequestOptions) {
      if (!options) fail("permission-denied", "Access denied");
      if (!window.isSecureContext || !navigator.bluetooth)
        fail(
          "unsupported",
          "Web Bluetooth requires a secure, supported browser",
        );
      if (choosing) fail("busy", "Device chooser already open");
      if (document.hidden) fail("cancelled", "Inactive guest");
      if (o.acceptAllDevices === !!o.filters.length)
        fail("invalid-argument", "Specify filters or accept all devices");
      const services = new Set(
        [...o.optionalServices, ...o.filters.flatMap((f) => f.services)].map(
          uuid,
        ),
      );
      const request = {
        ...(o.acceptAllDevices
          ? { acceptAllDevices: true as const }
          : { filters: o.filters.map(filter) }),
        optionalServices: o.optionalServices.map(uuid),
        exclusionFilters: o.exclusionFilters.length
          ? o.exclusionFilters.map(filter)
          : undefined,
      };
      choosing = true;
      const start = epoch;
      const available = canRemember(scope);
      let remember = false;
      let pending = true;
      let selected: BluetoothDevice | undefined;
      try {
        await options.confirm({
          writes: o.allowWrites,
          services: [...services],
          canRemember: available,
          choose: async (persist) => {
            signal.throwIfAborted();
            if (!pending || document.hidden || epoch !== start)
              fail("cancelled", "Inactive guest");
            pending = false;
            remember = persist === true && available;
            try {
              selected = await navigator.bluetooth.requestDevice(
                request as RequestDeviceOptions,
              );
            } catch (e) {
              if (error(e).code === "not-found")
                fail("cancelled", "No device selected");
              throw e;
            }
          },
        });
        signal.throwIfAborted();
        if (!selected || document.hidden || epoch !== start)
          fail("cancelled", "Device selection cancelled");
        const id = selected.id;
        const saved = readSaved(scope);
        const previous = saved.find((d) => d.id === id);
        const row = {
          id,
          alias:
            previous?.alias ?? grants.get(id)?.alias ?? crypto.randomUUID(),
          services: [...services],
          writes: o.allowWrites,
        };
        const key = grant(selected, row);
        if (scope && (remember || previous)) {
          const next = saved.filter((d) => d.id !== id);
          if (remember) next.push(row);
          if (!store(scope, next)) options.onRememberError?.();
        }
        // Unremembered devices are available within this session for reads only.
        if (remember) grants.delete(id);
        else grants.set(id, { ...row, writes: false });
        return key;
      } finally {
        pending = false;
        choosing = false;
      }
    },
    async devices() {
      if (!options) return [];
      if (!navigator.bluetooth?.getDevices)
        fail("unsupported", "Remembered devices unavailable");
      if (document.hidden) fail("cancelled", "Inactive guest");
      const start = epoch;
      const before = readSaved(scope);
      const session = new Map(grants);
      const devices = await navigator.bluetooth.getDevices();
      signal.throwIfAborted();
      if (document.hidden || start !== epoch)
        fail("cancelled", "Inactive guest");
      // getDevices includes powered-off devices. Missing IDs mean revoked consent.
      const ids = new Set(devices.map((d) => d.id));
      for (const [id, row] of session)
        if (!ids.has(id) && grants.get(id) === row) grants.delete(id);
      const saved = readSaved(scope);
      const allowed = saved.filter((d) => ids.has(d.id));
      // A chooser in this or another tab can finish while enumeration is pending.
      if (
        scope &&
        allowed.length !== saved.length &&
        JSON.stringify(saved) === JSON.stringify(before) &&
        !store(scope, allowed)
      )
        options.onRememberError?.();
      return devices.flatMap((d) => {
        const row = grants.get(d.id) ?? allowed.find((r) => r.id === d.id);
        return row && !owners.has(d.id) ? [grant(d, row)] : [];
      });
    },
    identity(id: number) {
      return device(id).alias;
    },
    name(id: number) {
      return device(id).raw.name;
    },
    connected(id: number) {
      return device(id).active;
    },
    connect(id: number) {
      const l = device(id);
      return l.run(() => l.connect());
    },
    disconnect(id: number) {
      device(id).disconnect();
    },
    async event(id: number, wait: boolean) {
      return device(id).next(wait);
    },
    async services(id: number, included: boolean, key?: string) {
      const parent = included ? child<Service>(id, "service") : undefined;
      const l = parent?.link ?? device(id);
      if (!l.active) fail("disconnected", "No connection");
      const u = key === undefined ? undefined : uuid(key);
      if (u && !l.services.has(u))
        fail("permission-denied", "Service outside grant");
      const list = await l.run(() =>
        parent
          ? parent.raw.getIncludedServices(u)
          : l.raw.gatt!.getPrimaryServices(u),
      );
      return list
        .filter((s) => l.services.has(s.uuid))
        .map((s) => add(l, "service", s));
    },
    async chars(id: number, key?: string) {
      const { link, raw } = child<Service>(id, "service");
      return (
        await link.run(() =>
          raw.getCharacteristics(key === undefined ? undefined : uuid(key)),
        )
      ).map((c) => add(link, "char", c));
    },
    async descriptors(id: number, key?: string) {
      const { link, raw } = child<Char>(id, "char");
      return (
        await link.run(() =>
          raw.getDescriptors(key === undefined ? undefined : uuid(key)),
        )
      ).map((d) => add(link, "desc", d));
    },
    uuid(id: number) {
      return child<Service | Char | Desc>(id, resources.kind(id)).raw.uuid;
    },
    primary(id: number) {
      return child<Service>(id, "service").raw.isPrimary;
    },
    properties(id: number) {
      const { link, raw } = child<Char>(id, "char");
      const p = raw.properties;
      return {
        broadcast: p.broadcast,
        read: p.read,
        write: link.writes && p.write,
        writeWithoutResponse: link.writes && p.writeWithoutResponse,
        notify: p.notify,
        indicate: p.indicate,
        authenticatedSignedWrites: link.writes && p.authenticatedSignedWrites,
        reliableWrite: link.writes && p.reliableWrite,
        writableAuxiliaries: link.writes && p.writableAuxiliaries,
      };
    },
    async read(id: number, descriptor: boolean) {
      const { link, raw } = child<Char | Desc>(
        id,
        descriptor ? "desc" : "char",
      );
      return bytes(await link.run(() => raw.readValue()));
    },
    write(
      id: number,
      value: Uint8Array,
      mode: "response" | "command" | "descriptor",
    ) {
      const { link, raw } = child<Char | Desc>(
        id,
        mode === "descriptor" ? "desc" : "char",
      );
      const data = value.slice();
      return link.run(() => {
        requireWrite(link);
        if (mode === "descriptor") return raw.writeValue(data);
        return mode === "response"
          ? (raw as Char).writeValueWithResponse(data)
          : (raw as Char).writeValueWithoutResponse(data);
      });
    },
    notify(id: number, start: boolean) {
      const { link, raw } = child<Char>(id, "char");
      return link.run(() =>
        start ? link.subscribe(id, raw) : link.stop(id, raw),
      );
    },
    drop(id: number) {
      resources.remove(id);
    },
  };
}

// The shared RPC transport stringifies exceptions. Carry typed errors as data.
type Ops = ReturnType<typeof operations>;
type Wire = {
  [K in keyof Ops]: (
    ...a: Parameters<Ops[K]>
  ) => Promise<
    | { ok: true; value: Awaited<ReturnType<Ops[K]>> }
    | { ok: false; error: BluetoothError }
  >;
};
function wire(ops: Ops): Wire {
  return Object.fromEntries(
    Object.entries(ops).map(([key, fn]) => [
      key,
      async (...args: unknown[]) => {
        try {
          return { ok: true, value: await Reflect.apply(fn, ops, args) };
        } catch (e) {
          return { ok: false, error: error(e) };
        }
      },
    ]),
  ) as Wire;
}
export function bluetoothBindings(
  remote: Operations<Wire>,
): ResourceImports<Api> {
  const ops = new Proxy({} as Operations<Ops>, {
    get:
      (_, key: keyof Ops) =>
      async (...args: unknown[]) => {
        const result = await Reflect.apply(remote[key], remote, args).catch(
          (e: unknown) => {
            throw error(e);
          },
        );
        if (!result.ok) throw result.error;
        return result.value;
      },
  });
  const first = <T extends Disposable>(items: T[]) => {
    if (!items.length) fail("not-found", "GATT attribute not found");
    for (const extra of items.slice(1)) extra[Symbol.dispose]();
    return items[0]!;
  };
  class Attribute extends Lease {
    constructor(id: number) {
      super(id, ops.drop);
    }
    async uuid() {
      return ops.uuid(this.key);
    }
  }
  class Descriptor extends Attribute {
    async readValue() {
      return ops.read(this.key, true);
    }
    async writeValue(value: Uint8Array) {
      return ops.write(this.key, value, "descriptor");
    }
  }
  class Characteristic extends Attribute {
    async id() {
      await this.uuid();
      return this.key;
    }
    async properties() {
      return ops.properties(this.key);
    }
    async readValue() {
      return ops.read(this.key, false);
    }
    async writeValueWithResponse(v: Uint8Array) {
      return ops.write(this.key, v, "response");
    }
    async writeValueWithoutResponse(v: Uint8Array) {
      return ops.write(this.key, v, "command");
    }
    async startNotifications() {
      return ops.notify(this.key, true);
    }
    async stopNotifications() {
      return ops.notify(this.key, false);
    }
    async getDescriptors(u?: string) {
      return (await ops.descriptors(this.key, u)).map(
        (id) => new Descriptor(id),
      );
    }
    async getDescriptor(u: string) {
      return first(await this.getDescriptors(u));
    }
  }
  class Service extends Attribute {
    async isPrimary() {
      return ops.primary(this.key);
    }
    async getCharacteristics(u?: string) {
      return (await ops.chars(this.key, u)).map((id) => new Characteristic(id));
    }
    async getCharacteristic(u: string) {
      return first(await this.getCharacteristics(u));
    }
    async getIncludedServices(u?: string): Promise<Service[]> {
      return (await ops.services(this.key, true, u)).map(
        (id) => new Service(id),
      );
    }
    async getIncludedService(u: string) {
      return first(await this.getIncludedServices(u));
    }
  }
  class Device extends Lease {
    constructor(id: number) {
      super(id, ops.drop);
    }
    async id() {
      return ops.identity(this.key);
    }
    async name() {
      return ops.name(this.key);
    }
    async connected() {
      return ops.connected(this.key);
    }
    async connect() {
      return ops.connect(this.key);
    }
    async disconnect() {
      return ops.disconnect(this.key);
    }
    async getPrimaryServices(u?: string) {
      return (await ops.services(this.key, false, u)).map(
        (id) => new Service(id),
      );
    }
    async getPrimaryService(u: string) {
      return first(await this.getPrimaryServices(u));
    }
    async receive() {
      return (await ops.event(this.key, true))!;
    }
    async pollEvent() {
      return ops.event(this.key, false);
    }
  }
  return {
    Device,
    Service,
    Characteristic,
    Descriptor,
    getAvailability: () => ops.availability(),
    async requestDevice(o) {
      return new Device(await ops.request(o));
    },
    async getDevices() {
      return (await ops.devices()).map((id) => new Device(id));
    },
  };
}
export function createBluetoothImports(
  signal: AbortSignal,
  options: BluetoothOptions | null,
) {
  const ops = wire(operations(signal, options));
  return {
    "druid:browser/bluetooth": expose(
      bluetoothBindings(localOps(ops, signal)),
      ops,
      signal,
    ),
  };
}
