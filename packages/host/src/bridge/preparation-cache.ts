import {
  prepareWasm,
  type PreparedWasm,
  type ResourceFetcher,
} from "./component";

type Entry = {
  controller: AbortController;
  promise: Promise<PreparedWasm>;
  users: number;
  bytes: number;
  settled: boolean;
};
/** Cache artifacts and generated bindings, never guest state or live workers. */
export class CanvasPreparationCache {
  private entries = new Map<string, Entry>();
  constructor(
    private fetchResource?: ResourceFetcher,
    private maxBytes = 64 * 1024 * 1024,
    private maxArtifactBytes = 32 * 1024 * 1024,
  ) {}
  load(url: string, signal: AbortSignal): Promise<PreparedWasm> {
    signal.throwIfAborted();
    let entry = this.entries.get(url);
    if (!entry) {
      const controller = new AbortController();
      const value: Entry = {
        controller,
        users: 0,
        bytes: 0,
        settled: false,
        promise: undefined!,
      };
      value.promise = prepareWasm(
        url,
        controller.signal,
        this.fetchResource,
        this.maxArtifactBytes,
      )
        .then((prepared) => {
          if (prepared.mode !== "canvas")
            throw new Error("CanvasFeed requires a canvas guest");
          value.settled = true;
          value.bytes =
            prepared.bytes.byteLength +
            prepared.files.reduce(
              (total, [, bytes]) => total + bytes.byteLength,
              0,
            );
          this.trim();
          return prepared;
        })
        .catch((error) => {
          if (this.entries.get(url) === value) this.entries.delete(url);
          throw error;
        });
      entry = value;
      this.entries.set(url, value);
    }
    // Insertion order is LRU order; a feed owns its fetch policy and cache.
    this.entries.delete(url);
    this.entries.set(url, entry);
    entry.users++;
    return new Promise<PreparedWasm>((resolve, reject) => {
      const release = () => {
        signal.removeEventListener("abort", abort);
        entry!.users--;
        if (!entry!.settled && entry!.users === 0) {
          entry!.controller.abort();
          if (this.entries.get(url) === entry) this.entries.delete(url);
        }
        this.trim();
      };
      const abort = () => {
        release();
        reject(signal.reason);
      };
      signal.addEventListener("abort", abort, { once: true });
      entry!.promise.then(
        (value) => {
          if (!signal.aborted) {
            release();
            resolve(value);
          }
        },
        (error) => {
          if (!signal.aborted) {
            release();
            reject(error);
          }
        },
      );
    });
  }
  private trim() {
    let total = [...this.entries.values()].reduce(
      (sum, entry) => sum + entry.bytes,
      0,
    );
    for (const [url, entry] of this.entries) {
      if (total <= this.maxBytes) break;
      if (!entry.settled || entry.users > 0) continue;
      total -= entry.bytes;
      this.entries.delete(url);
    }
  }
  invalidate(url: string) {
    this.entries.get(url)?.controller.abort();
    this.entries.delete(url);
  }
  dispose() {
    for (const entry of this.entries.values()) entry.controller.abort();
    this.entries.clear();
  }
}
