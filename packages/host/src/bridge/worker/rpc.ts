export interface RpcEndpoint {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  addEventListener(
    type: "message",
    listener: (event: MessageEvent) => void,
  ): void;
  removeEventListener(
    type: "message",
    listener: (event: MessageEvent) => void,
  ): void;
}
type Request = { rpc: "druid-v1"; id: number; path: string[]; args: unknown[] };
type Response = {
  rpc: "druid-v1";
  id: number;
  result?: unknown;
  error?: unknown;
  failed?: boolean;
};

/** Count binary payloads too; JSON length is not a resource budget. */
export function messageBytes(value: unknown, seen = new Set<object>()): number {
  if (typeof value === "string") return value.length * 2;
  if (value === null || typeof value !== "object") return 8;
  if (seen.has(value)) throw new Error("Cyclic RPC values are unsupported");
  seen.add(value);
  try {
    if (ArrayBuffer.isView(value)) return value.byteLength;
    if (value instanceof ArrayBuffer) return value.byteLength;
    if (typeof ImageBitmap !== "undefined" && value instanceof ImageBitmap)
      return value.width * value.height * 4;
    return Object.entries(value).reduce(
      (size, [key, item]) => size + key.length * 2 + messageBytes(item, seen),
      0,
    );
  } finally {
    seen.delete(value);
  }
}

export class RpcPeer {
  private next = 1;
  private incoming = 0;
  private pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: unknown) => void }
  >();
  setLimits(limits: { maxCalls: number; maxMessageBytes: number }) {
    this.limits = limits;
  }
  constructor(
    private endpoint: RpcEndpoint,
    private signal: AbortSignal,
    private handle: (path: string[], args: unknown[]) => unknown,
    private limits = { maxCalls: 128, maxMessageBytes: 16 * 1024 * 1024 },
  ) {
    endpoint.addEventListener("message", this.receive);
    signal.addEventListener(
      "abort",
      () => {
        endpoint.removeEventListener("message", this.receive);
        for (const pending of this.pending.values())
          pending.reject(signal.reason);
        this.pending.clear();
      },
      { once: true },
    );
  }
  private send(message: Request | Response) {
    this.signal.throwIfAborted();
    if (messageBytes(message) > this.limits.maxMessageBytes)
      throw new Error("Guest RPC message exceeds its byte limit");
    const transfer =
      "result" in message &&
      typeof ImageBitmap !== "undefined" &&
      message.result instanceof ImageBitmap
        ? [message.result]
        : [];
    this.endpoint.postMessage(message, transfer);
  }
  call<T = unknown>(path: string[], args: unknown[] = []): Promise<T> {
    if (this.signal.aborted) return Promise.reject(this.signal.reason);
    if (this.pending.size >= this.limits.maxCalls)
      return Promise.reject(new Error("Guest RPC call limit exceeded"));
    return new Promise<T>((resolve, reject) => {
      const id = this.next++;
      this.pending.set(id, { resolve: (value) => resolve(value as T), reject });
      try {
        this.send({ rpc: "druid-v1", id, path, args });
      } catch (error) {
        this.pending.delete(id);
        reject(error);
      }
    });
  }
  private receive = (event: MessageEvent<Request | Response>) => {
    const data = event.data;
    if (
      !data ||
      data.rpc !== "druid-v1" ||
      this.signal.aborted ||
      !Number.isSafeInteger(data.id)
    )
      return;
    if (!("path" in data)) {
      const pending = this.pending.get(data.id);
      if (!pending) return;
      this.pending.delete(data.id);
      if (data.failed) pending.reject(data.error);
      else pending.resolve(data.result);
      return;
    }
    void (async () => {
      let result: unknown;
      let error: unknown;
      let failed = false;
      try {
        if (
          this.incoming >= this.limits.maxCalls ||
          messageBytes(data) > this.limits.maxMessageBytes
        )
          throw new Error("Guest RPC limit exceeded");
        this.incoming++;
        try {
          result = await this.handle(data.path, data.args);
        } finally {
          this.incoming--;
        }
      } catch (cause) {
        failed = true;
        error = cause instanceof Error ? cause.message : cause;
      }
      if (this.signal.aborted) {
        if (typeof ImageBitmap !== "undefined" && result instanceof ImageBitmap)
          result.close();
        return;
      }
      try {
        this.send({ rpc: "druid-v1", id: data.id, result, error, failed });
      } catch (cause) {
        if (typeof ImageBitmap !== "undefined" && result instanceof ImageBitmap)
          result.close();
        this.send({
          rpc: "druid-v1",
          id: data.id,
          failed: true,
          error: String(cause),
        });
      }
    })();
  };
}
