import { createStorage, type SaveOptions } from "./storage";
import { Resources } from "../browser/resources";

const MAX_TIMEOUT = 0x7fffffff;
const checkU64 = (value: bigint) => {
  if (value < 0n || value > 0xffffffffffffffffn)
    throw new RangeError("Expected a u64");
  return value;
};

/** Portable contracts, implemented without filesystem, sockets, or process APIs. */
export function createWasi(
  signal: AbortSignal,
  options: SaveOptions = {},
): Record<string, Record<string, unknown>> {
  const resources =
    options.resources ?? new Resources(signal, options.maxResources);
  const monotonicNow = () => {
    signal.throwIfAborted();
    return BigInt(Math.floor(performance.now() * 1e6));
  };
  class Pollable {
    private timer?: ReturnType<typeof setTimeout>;
    private disposed = false;
    private settle!: () => void;
    private reject!: (reason: unknown) => void;
    private promise: Promise<void>;
    private readonly handle: number;
    constructor(private deadline: bigint) {
      this.promise = new Promise<void>((resolve, reject) => {
        this.settle = resolve;
        this.reject = reject;
      });
      // A dropped pollable need not have any active waiter.
      void this.promise.catch(() => {});
      this.handle = resources.add("pollable", this, () => this.stop());
      this.arm();
    }
    private arm() {
      const remaining = this.deadline - monotonicNow();
      if (remaining <= 0n) {
        this.settle();
        return;
      }
      const milliseconds = Number((remaining + 999999n) / 1000000n);
      this.timer = setTimeout(
        () => this.arm(),
        Math.min(MAX_TIMEOUT, milliseconds),
      );
    }
    ready() {
      if (this.disposed) throw new Error("Pollable disposed");
      return monotonicNow() >= this.deadline;
    }
    block() {
      if (this.disposed) throw new Error("Pollable disposed");
      return this.promise;
    }
    [Symbol.dispose]() {
      if (!this.disposed) resources.remove(this.handle);
    }
    private stop() {
      if (this.disposed) return;
      this.disposed = true;
      clearTimeout(this.timer);
      this.reject(new Error("Pollable disposed"));
    }
  }
  const randomBytes = (length: bigint) => {
    signal.throwIfAborted();
    checkU64(length);
    if (length > 1024n * 1024n)
      throw new RangeError("Random request exceeds 1 MiB");
    const bytes = new Uint8Array(Number(length));
    for (let offset = 0; offset < bytes.length; offset += 65536)
      crypto.getRandomValues(bytes.subarray(offset, offset + 65536));
    return bytes;
  };
  const randomU64 = () =>
    new DataView(randomBytes(8n).buffer).getBigUint64(0, true);
  let seed: [bigint, bigint] | undefined;
  return {
    "wasi:clocks/wall-clock": {
      now: () => {
        signal.throwIfAborted();
        const now = Date.now();
        return {
          seconds: BigInt(Math.floor(now / 1000)),
          nanoseconds: (now % 1000) * 1e6,
        };
      },
      resolution: () => ({ seconds: 0n, nanoseconds: 1e6 }),
    },
    "wasi:clocks/monotonic-clock": {
      now: monotonicNow,
      resolution: () => 1000000n,
      subscribeInstant: (instant: bigint) => new Pollable(checkU64(instant)),
      subscribeDuration: (duration: bigint) =>
        new Pollable(monotonicNow() + checkU64(duration)),
    },
    "wasi:io/poll": {
      Pollable,
      async poll(values: Pollable[]) {
        if (!values.length)
          throw new Error("poll requires at least one pollable");
        await Promise.race(values.map((value) => value.block()));
        return Uint32Array.from(
          values.flatMap((value, index) => (value.ready() ? [index] : [])),
        );
      },
    },
    "wasi:random/random": {
      getRandomBytes: randomBytes,
      getRandomU64: randomU64,
    },
    "wasi:random/insecure": {
      getInsecureRandomBytes: randomBytes,
      getInsecureRandomU64: randomU64,
    },
    "wasi:random/insecure-seed": {
      insecureSeed: () => {
        signal.throwIfAborted();
        return (seed ??= [randomU64(), randomU64()]);
      },
    },
    "druid:openui/storage": {
      available: () => !signal.aborted && !!options.storageId && !!globalThis.indexedDB,
    },
    "wasi:keyvalue/store": createStorage(signal, { ...options, resources }),
  };
}

/** QuickJS's unused internal WASI imports are denied, never delegated to JS globals. */
export function deniedRuntimeImports(
  names: readonly string[] = [],
): Record<string, Record<string, unknown>> {
  const denied = new Proxy(
    {},
    {
      get(_, name) {
        const trap = () => {
          throw new Error(`Unavailable runtime capability: ${String(name)}`);
        };
        trap.prototype = new Proxy({}, { get: () => trap });
        return trap;
      },
    },
  );
  return Object.fromEntries(
    names
      .filter((name) => name.startsWith("wasi:"))
      .map((name) => [name.replace(/@[^@]+$/, ""), denied]),
  );
}
