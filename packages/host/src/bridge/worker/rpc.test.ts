import { expect, it } from "vitest";
import { messageBytes, RpcPeer } from "./rpc";

class Port {
  peer?: Port;
  listeners = new Set<(event: MessageEvent) => void>();
  postMessage(message: unknown) {
    const data = structuredClone(message);
    queueMicrotask(() => {
      for (const fn of this.peer!.listeners)
        fn(new MessageEvent("message", { data }));
    });
  }
  addEventListener(_type: "message", fn: (event: MessageEvent) => void) {
    this.listeners.add(fn);
  }
  removeEventListener(_type: "message", fn: (event: MessageEvent) => void) {
    this.listeners.delete(fn);
  }
}
function ports() {
  const a = new Port(),
    b = new Port();
  a.peer = b;
  b.peer = a;
  return [a, b] as const;
}

it("preserves binary data, bigint, WIT errors and independent concurrent calls", async () => {
  const [a, b] = ports();
  const controller = new AbortController();
  const client = new RpcPeer(a, controller.signal, () => {});
  new RpcPeer(b, controller.signal, ([method], args) => {
    if (method === "deny") throw { tag: "access-denied" };
    return args;
  });
  const [first, second] = await Promise.all([
    client.call<[Uint8Array, bigint]>(["echo"], [Uint8Array.of(0, 255), 42n]),
    client.call(["echo"], ["Unicode 🌳"]),
  ]);
  expect(Array.from(first[0])).toEqual([0, 255]);
  expect(first[1]).toBe(42n);
  expect(second).toEqual(["Unicode 🌳"]);
  await expect(client.call(["deny"])).rejects.toEqual({ tag: "access-denied" });
  controller.abort();
  expect(a.listeners.size + b.listeners.size).toBe(0);
});

it("bounds calls and bytes, aborts pending work and ignores late replies", async () => {
  const [a, b] = ports();
  const controller = new AbortController();
  let release!: (value: unknown) => void;
  const client = new RpcPeer(a, controller.signal, () => {}, {
    maxCalls: 1,
    maxMessageBytes: 512,
  });
  new RpcPeer(
    b,
    new AbortController().signal,
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  await expect(client.call(["large"], [new Uint8Array(1024)])).rejects.toThrow(
    "byte limit",
  );
  const pending = client.call(["wait"]);
  await expect(client.call(["overflow"])).rejects.toThrow("call limit");
  const rejected = expect(pending).rejects.toBeDefined();
  controller.abort();
  await rejected;
  release?.("late");
  expect(a.listeners.size).toBe(0);
});

it("counts shared binary data without confusing it with a cycle", () => {
  const data = new Uint8Array(16);
  expect(messageBytes([data, data])).toBeGreaterThanOrEqual(32);
  const cyclic: unknown[] = [];
  cyclic.push(cyclic);
  expect(() => messageBytes(cyclic)).toThrow("Cyclic");
});
