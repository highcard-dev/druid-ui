import {
  Lease,
  expose,
  localOps,
  type ResourceImports,
  type Operations,
} from "./resource-api";
import { Resources } from "./resources";
import type {
  Event as SocketEvent,
  Frame,
  ReadyState,
} from "druid:browser/websocket";

const LIMIT = 4 * 1024 * 1024;
const size = (event: SocketEvent) =>
  event.tag === "close"
    ? 0
    : event.val.tag === "text"
      ? event.val.val.length * 2
      : event.val.val.byteLength;
const failure = (error: unknown) =>
  error == null
    ? "WebSocket connection cancelled"
    : error instanceof Error
      ? error.message
      : String(error);

/** One browser socket. Binary frames never pass through JSON or React state. */
class Socket {
  readonly ws: WebSocket;
  readonly opened: Promise<void>;
  private resolveOpen!: () => void;
  private rejectOpen!: (reason: string) => void;
  private queue: SocketEvent[] = [];
  private bytes = 0;
  private waiting?: {
    resolve: (event: SocketEvent) => void;
    reject: (reason: string) => void;
  };
  private timer: number;
  private finished = false;

  constructor(url: string, protocols: string[]) {
    this.ws = new WebSocket(url, protocols);
    this.ws.binaryType = "arraybuffer";
    this.opened = new Promise((resolve, reject) => {
      this.resolveOpen = resolve;
      this.rejectOpen = reject;
    });
    this.timer = window.setTimeout(
      () => this.dispose("WebSocket connection timed out"),
      15000,
    );
    this.ws.addEventListener("open", this.onOpen);
    this.ws.addEventListener("message", this.onMessage);
    this.ws.addEventListener("close", this.onClose);
    this.ws.addEventListener("error", this.onError);
  }
  private onOpen = () => {
    clearTimeout(this.timer);
    this.resolveOpen();
  };
  private onError = () => this.rejectOpen("WebSocket connection failed");
  private onMessage = ({ data }: MessageEvent<string | ArrayBuffer>) => {
    const event: SocketEvent = {
      tag: "message",
      val:
        typeof data === "string"
          ? { tag: "text", val: data }
          : { tag: "binary", val: new Uint8Array(data) },
    };
    if (this.bytes + size(event) > LIMIT || this.queue.length >= 256) {
      this.queue = [];
      this.bytes = 0;
      this.ws.close(4009, "Receive queue limit exceeded");
      this.finish({
        tag: "close",
        val: {
          code: 4009,
          reason: "Receive queue limit exceeded",
          wasClean: false,
        },
      });
    } else this.emit(event);
  };
  private onClose = (event: CloseEvent) =>
    this.finish({
      tag: "close",
      val: { code: event.code, reason: event.reason, wasClean: event.wasClean },
    });
  private emit(event: SocketEvent) {
    if (this.waiting) {
      const { resolve } = this.waiting;
      this.waiting = undefined;
      resolve(event);
    } else {
      this.queue.push(event);
      this.bytes += size(event);
    }
  }
  private detach() {
    clearTimeout(this.timer);
    this.ws.removeEventListener("open", this.onOpen);
    this.ws.removeEventListener("message", this.onMessage);
    this.ws.removeEventListener("close", this.onClose);
    this.ws.removeEventListener("error", this.onError);
  }
  private finish(event: SocketEvent) {
    this.finished = true;
    this.detach();
    this.rejectOpen("WebSocket closed before opening");
    this.emit(event);
  }
  receive(): Promise<SocketEvent> {
    if (this.waiting)
      return Promise.reject("Only one receive may wait per WebSocket");
    const event = this.queue.shift();
    if (event) {
      this.bytes -= size(event);
      return Promise.resolve(event);
    }
    if (this.finished) return Promise.reject("WebSocket closed");
    return new Promise((resolve, reject) => {
      this.waiting = { resolve, reject };
    });
  }
  send(frame: Frame) {
    if (this.ws.readyState !== WebSocket.OPEN) throw "WebSocket is not open";
    const bytes =
      frame.tag === "text"
        ? new TextEncoder().encode(frame.val).byteLength
        : frame.val.byteLength;
    if (this.ws.bufferedAmount + bytes > LIMIT)
      throw "WebSocket send buffer is full";
    try {
      this.ws.send(frame.val);
    } catch {
      throw "WebSocket send failed";
    }
  }
  dispose(reason: string) {
    this.detach();
    this.rejectOpen(reason);
    this.waiting?.reject(reason);
    this.waiting = undefined;
    this.queue = [];
    this.bytes = 0;
    if (
      this.ws.readyState === WebSocket.OPEN ||
      this.ws.readyState === WebSocket.CONNECTING
    )
      this.ws.close(1000, "UI connection closed");
  }
}

/** A fresh factory call per guest: no shared handles, auth injection, proxy or reconnect loop. */
function sockets(
  signal: AbortSignal,
  confirm: (url: string) => Promise<unknown>,
) {
  const resources = new Resources(signal);
  const get = (id: number) => resources.get<Socket>(id, "socket");
  return {
    async connect(url: string, protocols: string[]) {
      const address = new URL(url);
      if (
        !["ws:", "wss:"].includes(address.protocol) ||
        address.username ||
        address.password ||
        address.hash
      )
        throw "Use ws:// or wss:// without credentials or fragments";
      await confirm(url);
      signal.throwIfAborted();
      const socket = new Socket(url, protocols);
      void socket.opened.catch(() => {});
      const id = resources.add("socket", socket, () =>
        socket.dispose(signal.aborted ? "UI unloaded" : "WebSocket dropped"),
      );
      try {
        await socket.opened;
        signal.throwIfAborted();
        return id;
      } catch (error) {
        if (!signal.aborted) resources.remove(id);
        throw failure(error);
      }
    },
    url: (id: number) => get(id).ws.url,
    protocol: (id: number) => get(id).ws.protocol,
    readyState: (id: number): ReadyState =>
      (["connecting", "open", "closing", "closed"] as const)[
        get(id).ws.readyState
      ]!,
    bufferedAmount: (id: number) => BigInt(get(id).ws.bufferedAmount),
    send: (id: number, data: Frame) => get(id).send(data),
    receive: (id: number) => get(id).receive(),
    close(id: number, code?: number, reason?: string) {
      const socket = get(id);
      try {
        socket.ws.close(code, reason);
      } catch {
        throw "Invalid WebSocket close code or reason";
      }
    },
    drop(id: number) {
      resources.remove(id);
    },
  };
}

export function socketBindings(
  ops: Operations<ReturnType<typeof sockets>>,
): ResourceImports<typeof import("druid:browser/websocket")> {
  class WebSocket extends Lease {
    async url() {
      return ops.url(this.key);
    }
    async protocol() {
      return ops.protocol(this.key);
    }
    async readyState() {
      return ops.readyState(this.key);
    }
    async bufferedAmount() {
      return ops.bufferedAmount(this.key);
    }
    async send(data: Frame) {
      return ops.send(this.key, data);
    }
    async receive() {
      return ops.receive(this.key);
    }
    async close(code?: number, reason?: string) {
      return ops.close(this.key, code, reason);
    }
  }
  return {
    WebSocket,
    async connect(url, protocols) {
      return new WebSocket(await ops.connect(url, protocols), ops.drop);
    },
  };
}
export function createWebSocketImports(
  signal: AbortSignal,
  confirm: (url: string) => Promise<unknown>,
) {
  const ops = sockets(signal, confirm);
  return {
    "druid:browser/websocket": expose(
      socketBindings(localOps(ops, signal)),
      ops,
      signal,
    ),
  };
}
