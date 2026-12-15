import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createWebSocketImports } from "./websocket";

class FakeSocket extends EventTarget {
  static OPEN = 1;
  static CONNECTING = 0;
  static instances: FakeSocket[] = [];
  readyState = 0;
  bufferedAmount = 0;
  binaryType = "blob";
  protocol = "game";
  constructor(
    readonly url: string,
    readonly protocols: string[],
  ) {
    super();
    FakeSocket.instances.push(this);
  }
  send = vi.fn();
  close = vi.fn((code: number, _reason: string) => {
    if (code !== 1000 && (code < 3000 || code > 4999))
      throw new Error("invalid code");
    this.readyState = 3;
  });
  open() {
    this.readyState = 1;
    this.dispatchEvent(new Event("open"));
  }
  message(data: string | ArrayBuffer) {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }
  end() {
    this.readyState = 3;
    this.dispatchEvent(
      new CloseEvent("close", { code: 1000, reason: "done", wasClean: true }),
    );
  }
}
beforeEach(() => {
  FakeSocket.instances = [];
  vi.stubGlobal("WebSocket", FakeSocket);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const setup = () => {
  const controller = new AbortController(),
    confirm = vi.fn().mockResolvedValue(undefined);
  const api = createWebSocketImports(controller.signal, confirm)[
    "druid:browser/websocket"
  ];
  const open = async () => {
    const promise = api.connect("wss://example.test/game", ["game"]);
    await vi.waitFor(() =>
      expect(FakeSocket.instances.length).toBeGreaterThan(0),
    );
    const ws = FakeSocket.instances.at(-1)!;
    ws.open();
    return { ws, connection: await promise };
  };
  return { controller, confirm, api, open };
};

it("confirms first, returns protocol, and never injects Druid credentials or custom headers", async () => {
  const { open, confirm, controller } = setup();
  const { ws, connection } = await open();
  expect(confirm).toHaveBeenCalledWith(ws.url);
  expect(ws.protocols).toEqual(["game"]);
  expect(ws.binaryType).toBe("arraybuffer");
  expect(await connection.protocol()).toBe("game");
  expect(await connection.url()).toBe(ws.url);
  expect(await connection.readyState()).toBe("open");
  expect(await connection.bufferedAmount()).toBe(0n);
  controller.abort();
});
it("sends and receives text and binary directly, retaining binary buffers without JSON/base64", async () => {
  const { open, controller } = setup();
  const { ws, connection } = await open();
  const bytes = new Uint8Array([0, 255, 3, 4]);
  await connection.send({ tag: "binary", val: bytes });
  expect(ws.send).toHaveBeenCalledWith(bytes);
  await connection.send({ tag: "text", val: "hello" });
  expect(ws.send).toHaveBeenLastCalledWith("hello");
  const receive = connection.receive();
  ws.message(bytes.buffer);
  const event = await receive;
  expect(event).toEqual({ tag: "message", val: { tag: "binary", val: bytes } });
  if (event.tag === "message" && event.val.tag === "binary")
    expect(event.val.val.buffer).toBe(bytes.buffer);
  ws.message("queued");
  expect(await connection.receive()).toEqual({
    tag: "message",
    val: { tag: "text", val: "queued" },
  });
  controller.abort();
});
it("drains queued messages before reporting remote close and releasing its handle", async () => {
  const { open } = setup();
  const { ws, connection } = await open();
  ws.message("last");
  ws.end();
  expect((await connection.receive()).tag).toBe("message");
  expect(await connection.receive()).toEqual({
    tag: "close",
    val: { code: 1000, reason: "done", wasClean: true },
  });
  await expect(connection.send({ tag: "text", val: "late" })).rejects.toContain(
    "not open",
  );
});
it("closes sockets and rejects pending receives when the guest unloads", async () => {
  const { open, controller } = setup();
  const { ws, connection } = await open();
  const receive = connection.receive();
  const rejected = expect(receive).rejects.toContain("UI unloaded");
  controller.abort();
  await rejected;
  expect(ws.close).toHaveBeenCalledExactlyOnceWith(
    1000,
    "UI connection closed",
  );
  await expect(connection.send({ tag: "text", val: "late" })).rejects.toContain(
    "abort",
  );
});
it("does not open after rejected or late confirmation following unload", async () => {
  const { api, confirm, controller } = setup();
  confirm.mockRejectedValueOnce(new Error("cancelled"));
  await expect(api.connect("wss://example.test", [])).rejects.toBe("cancelled");
  let resolve!: () => void;
  confirm.mockImplementationOnce(
    () =>
      new Promise<void>((r) => {
        resolve = r;
      }),
  );
  const connecting = api.connect("wss://example.test", []);
  controller.abort();
  resolve();
  await expect(connecting).rejects.toContain("abort");
  expect(FakeSocket.instances).toHaveLength(0);
});
it.each([
  "https://example.test",
  "file:///socket",
  "wss://user:password@example.test",
])("rejects unsupported URL %s before confirmation", async (url) => {
  const { api, confirm } = setup();
  await expect(api.connect(url, [])).rejects.toBeTypeOf("string");
  expect(confirm).not.toHaveBeenCalled();
  expect(FakeSocket.instances).toHaveLength(0);
});
it("isolates handles between guests and supports explicit close without leaking pending work", async () => {
  const { open } = setup();
  const { ws, connection } = await open();
  const other = setup();
  expect(connection).not.toBeInstanceOf(other.api.WebSocket);
  const waiting = connection.receive(),
    rejection = expect(waiting).rejects.toContain("dropped");
  await expect(connection.close(1001, "")).rejects.toContain(
    "Invalid WebSocket close",
  );
  await connection.close(1000, "finished");
  connection[Symbol.dispose]();
  await rejection;
  expect(ws.close).toHaveBeenLastCalledWith(1000, "finished");
  await expect(connection.receive()).rejects.toContain("dropped");
});
it("rejects concurrent receives without cancelling the first", async () => {
  const { open, controller } = setup();
  const { ws, connection } = await open();
  const first = connection.receive();
  await expect(connection.receive()).rejects.toContain("Only one receive");
  ws.message("first");
  expect((await first).tag).toBe("message");
  controller.abort();
});
it("bounds send backlog and incoming message count/bytes", async () => {
  const { open } = setup();
  const { ws, connection } = await open();
  ws.bufferedAmount = 4 * 1024 * 1024;
  await expect(connection.send({ tag: "text", val: "full" })).rejects.toContain(
    "buffer is full",
  );
  expect(ws.send).not.toHaveBeenCalled();
  for (let i = 0; i < 257; i++) ws.message("queued");
  expect(await connection.receive()).toEqual({
    tag: "close",
    val: {
      code: 4009,
      reason: "Receive queue limit exceeded",
      wasClean: false,
    },
  });
  const fresh = await open();
  fresh.ws.message(new ArrayBuffer(4 * 1024 * 1024 + 1));
  expect((await fresh.connection.receive()).tag).toBe("close");
});
it("times out failed handshakes and releases resources on opening errors", async () => {
  vi.useFakeTimers();
  const { api } = setup();
  const opening = api.connect("wss://example.test", []);
  const rejection = expect(opening).rejects.toContain("timed out");
  await vi.advanceTimersByTimeAsync(15000);
  await rejection;
  expect(FakeSocket.instances[0]!.close).toHaveBeenCalled();
  const failed = api.connect("wss://example.test", []);
  const failedAssertion = expect(failed).rejects.toContain("connection failed");
  await Promise.resolve();
  FakeSocket.instances.at(-1)!.dispatchEvent(new Event("error"));
  await failedAssertion;
});
it("uses the same resource methods over the worker transport", async () => {
  const { controller, api } = setup();
  const { transport, remoteOps } = await import("./resource-api");
  const { socketBindings } = await import("./websocket");
  const { RpcPeer } = await import("../worker/rpc");
  const { port1, port2 } = new MessageChannel();
  port1.start();
  port2.start();
  const ops = transport(api);
  new RpcPeer(port1, controller.signal, ([, method], args) =>
    (ops[method!] as Function)(...args),
  );
  const peer = new RpcPeer(port2, controller.signal, () => {
    throw Error("unexpected call");
  });
  const worker = socketBindings(remoteOps(peer, "druid:browser/websocket"));
  try {
    const opening = worker.connect("wss://example.test", []);
    await vi.waitFor(() => expect(FakeSocket.instances.length).toBe(1));
    const ws = FakeSocket.instances[0]!;
    ws.open();
    const resource = await opening;
    await resource.send({ tag: "text", val: "hello" });
    expect(ws.send).toHaveBeenCalledWith("hello");
    resource[Symbol.dispose]();
    await vi.waitFor(() => expect(ws.close).toHaveBeenCalledTimes(1));
  } finally {
    controller.abort();
    port1.close();
    port2.close();
  }
});
