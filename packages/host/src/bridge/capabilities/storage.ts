/** IndexedDB is available in both dedicated workers and the page. */
import { Resources } from "../browser/resources";
export interface SaveOptions {
  storageId?: string;
  /** @internal Host-selected cache partition for a connected provider. */
  connectedCacheId?: string;
  allowWrite?: () => boolean;
  maxFilesystemBytes?: number;
  restricted?: boolean;
  maxBytes?: number;
  maxValueBytes?: number;
  /** @internal Share the instance's resource budget across WIT interfaces. */
  resources?: Resources;
  maxResources?: number;
}
const failure = (message: string) => ({ tag: "other", val: message });
const DB = "druid-ui-saves-v1";
type Entry = { scope: string; key: string; value: Uint8Array };

export function createStorage(signal: AbortSignal, options: SaveOptions = {}) {
  const resources =
    options.resources ?? new Resources(signal, options.maxResources);
  let connection: Promise<IDBDatabase> | undefined;
  const scope = options.storageId;
  const maxValueBytes = options.maxValueBytes ?? 8 * 1024 * 1024;
  const encoder = new TextEncoder();
  const assertOpen = () => {
    if (signal.aborted) throw failure("Save session disposed");
    if (!scope) throw { tag: "access-denied" };
  };
  const database = () => {
    assertOpen();
    return (connection ??= new Promise<IDBDatabase>((resolve, reject) => {
      let blocked = false;
      const request = globalThis.indexedDB?.open(DB, 1);
      if (!request) throw new Error("IndexedDB is unavailable");
      request.onupgradeneeded = () => {
        request.result
          .createObjectStore("entries", { keyPath: ["scope", "key"] })
          .createIndex("scope", "scope");
      };
      request.onerror = () => reject(request.error ?? "Could not open saves");
      request.onblocked = () => {
        blocked = true;
        reject("Save database upgrade is blocked by another tab");
      };
      request.onsuccess = () => {
        const db = request.result;
        if (blocked || signal.aborted) {
          db.close();
          reject("Save session disposed");
          return;
        }
        db.onversionchange = () => {
          connection = undefined;
          db.close();
        };
        signal.addEventListener("abort", () => db.close(), { once: true });
        resolve(db);
      };
    }).catch((error) => {
      connection = undefined;
      throw failure(error instanceof Error ? error.message : String(error));
    }));
  };
  async function transaction<T>(
    mode: IDBTransactionMode,
    action: (
      store: IDBObjectStore,
      result: (value: T) => void,
      fail: (error: unknown) => void,
    ) => void,
  ): Promise<T> {
    if (mode === "readwrite" && options.allowWrite?.() === false)
      throw { tag: "access-denied" };
    const db = await database();
    assertOpen();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction("entries", mode);
      let value: T;
      let detail: unknown;
      const abort = () => {
        try {
          tx.abort();
        } catch {
          /* Already completed. */
        }
      };
      signal.addEventListener("abort", abort, { once: true });
      const cleanup = () => signal.removeEventListener("abort", abort);
      tx.oncomplete = () => {
        cleanup();
        resolve(value);
      };
      tx.onabort = tx.onerror = () => {
        cleanup();
        reject(
          detail ?? failure(tx.error?.message ?? "Save transaction failed"),
        );
      };
      try {
        action(
          tx.objectStore("entries"),
          (result) => {
            value = result;
          },
          (error) => {
            detail = error;
            abort();
          },
        );
      } catch (error) {
        detail = error;
        abort();
      }
    });
  }
  class Bucket {
    disposed = false;
    handle = resources.add("save-bucket", this, () => {
      this.disposed = true;
    });
    async get(key: string) {
      if (this.disposed) throw failure("Save bucket disposed");
      return transaction<Uint8Array | undefined>("readonly", (store, done) => {
        const request = store.get([scope!, key]);
        request.onsuccess = () =>
          done((request.result as Entry | undefined)?.value);
      });
    }
    async set(key: string, bytes: Uint8Array) {
      if (this.disposed) throw failure("Save bucket disposed");
      assertOpen();
      if (bytes.byteLength > maxValueBytes)
        throw failure(`Save value exceeds the ${maxValueBytes} byte limit`);
      const keyBytes = encoder.encode(key).byteLength;
      if (keyBytes > 4096) throw failure("Save key exceeds 4 KiB");
      const value = bytes.slice();
      // One read/write transaction serializes quota accounting across tabs.
      return transaction<void>("readwrite", (store, done, fail) => {
        // A cursor keeps large saves out of memory while counting other keys.
        let size = value.byteLength + keyBytes;
        const request = store.index("scope").openCursor(scope);
        request.onsuccess = () => {
          const cursor = request.result;
          if (cursor) {
            const entry = cursor.value as Entry;
            if (entry.key !== key)
              size +=
                entry.value.byteLength + encoder.encode(entry.key).byteLength;
          }
          if (size > (options.maxBytes ?? 64 * 1024 * 1024)) {
            fail(failure("Game save quota exceeded"));
            return;
          }
          if (cursor) {
            cursor.continue();
            return;
          }
          store.put({ scope: scope!, key, value } satisfies Entry);
          done(undefined);
        };
      });
    }
    async delete(key: string) {
      if (this.disposed) throw failure("Save bucket disposed");
      return transaction<void>("readwrite", (store, done) => {
        store.delete([scope!, key]);
        done(undefined);
      });
    }
    async exists(key: string) {
      return (await this.get(key)) !== undefined;
    }
    async listKeys(cursor?: string) {
      if (this.disposed) throw failure("Save bucket disposed");
      const offset = cursor === undefined ? 0 : Number(cursor);
      if (!Number.isSafeInteger(offset) || offset < 0)
        throw failure("Invalid save cursor");
      return transaction<{ keys: string[]; cursor?: string }>(
        "readonly",
        (store, done) => {
          const request = store.index("scope").getAllKeys(scope);
          request.onsuccess = () => {
            // IndexedDB returns matching primary keys in [scope, key] order.
            const keys = (request.result as [string, string][]).map(
              ([, key]) => key,
            );
            const end = Math.min(keys.length, offset + 100);
            done({
              keys: keys.slice(offset, end),
              cursor: end < keys.length ? String(end) : undefined,
            });
          };
        },
      );
    }
    [Symbol.dispose]() {
      if (!this.disposed) resources.remove(this.handle);
    }
  }
  return {
    Bucket,
    open(identifier: string) {
      assertOpen();
      if (identifier !== "default") throw { tag: "no-such-store" };
      try {
        if (typeof globalThis.indexedDB?.open !== "function")
          throw new Error("IndexedDB is unavailable");
        return new Bucket();
      } catch (error) {
        throw failure(error instanceof Error ? error.message : String(error));
      }
    },
  };
}
