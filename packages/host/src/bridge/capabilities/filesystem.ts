import type { SaveOptions } from "./storage";
import type { Resources } from "../browser/resources";

type Dir = FileSystemDirectoryHandle;
type FileHandle = FileSystemFileHandle;
type Entry = Dir | FileHandle;
type Rights = {
  read?: boolean;
  write?: boolean;
  mutateDirectory?: boolean;
  fileIntegritySync?: boolean;
  dataIntegritySync?: boolean;
  requestedWriteSync?: boolean;
};
type Open = {
  create?: boolean;
  directory?: boolean;
  exclusive?: boolean;
  truncate?: boolean;
};
type Item = { name: string; type: string };
const CHUNK = 4 * 1024 * 1024;
const MAX_ENTRIES = 65_536;
const MAX_DEPTH = 64;
function fail(code: string): never {
  throw code;
}
function codeOf(e: unknown) {
  if (typeof e === "string") return e;
  const codes: Record<string, string> = {
    NotFoundError: "no-entry",
    TypeMismatchError: "not-directory",
    QuotaExceededError: "quota",
    InvalidModificationError: "not-empty",
    NotAllowedError: "not-permitted",
    SecurityError: "access",
    NoModificationAllowedError: "busy",
    AbortError: "interrupted",
    TypeError: "invalid",
  };
  return e instanceof Error ? (codes[e.name] ?? "io") : "io";
}
async function result<T>(fn: () => Promise<T>) {
  try {
    return await fn();
  } catch (e) {
    fail(codeOf(e));
  }
}
function number(n: bigint) {
  if (n < 0n || n > BigInt(Number.MAX_SAFE_INTEGER)) fail("overflow");
  return Number(n);
}
function entries(dir: Dir) {
  return (dir as Dir & { values(): AsyncIterable<Entry> }).values();
}
function kind(entry: Entry) {
  return entry.kind === "file" ? "regular-file" : "directory";
}
async function lookup(dir: Dir, name: string): Promise<Entry | undefined> {
  try {
    return await dir.getFileHandle(name);
  } catch (e) {
    if (codeOf(e) === "no-entry") return;
    if (codeOf(e) !== "not-directory") throw e;
    return dir.getDirectoryHandle(name);
  }
}
async function stat(entry: Entry) {
  const f = entry.kind === "file" ? await entry.getFile() : undefined;
  return {
    type: kind(entry),
    linkCount: 1n,
    size: BigInt(f?.size ?? 0),
    dataModificationTimestamp: f
      ? {
          seconds: BigInt(Math.floor(f.lastModified / 1000)),
          nanoseconds: (f.lastModified % 1000) * 1e6,
        }
      : undefined,
  };
}
async function measure(dir: Dir, usage = { bytes: 0, count: 0 }) {
  for await (const entry of entries(dir)) {
    if (++usage.count > MAX_ENTRIES) fail("quota");
    if (entry.kind === "directory") await measure(entry, usage);
    else usage.bytes += (await entry.getFile()).size;
  }
  return usage;
}

// A fresh host takes ownership under the same cross-tab lock and recounts.
// The owner marker is a sibling of the mount, never a guest-visible path.
export function createFilesystem(
  signal: AbortSignal,
  options: SaveOptions & { resources: Resources },
  Pollable: new (deadline: bigint) => unknown,
): Record<string, Record<string, unknown>> {
  const limit = options.maxFilesystemBytes ?? 4 * 1024 ** 3;
  const writable = () => !signal.aborted && (options.allowWrite?.() ?? true);
  function checkWrite() {
    if (!writable()) fail("not-permitted");
  }
  let root: Dir, owner: FileHandle, lock: string, token: string;
  let usage: { bytes: number; count: number } | undefined;
  let mount: Promise<void> | undefined;
  async function init(scope: string) {
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(scope),
    );
    lock =
      (options.restricted ? "druid-connected-cache-v1-" : "druid-wasi-v1-") +
      Array.from(new Uint8Array(digest), (n) =>
        n.toString(16).padStart(2, "0"),
      ).join("");
    token = crypto.randomUUID();
    const base = await navigator.storage.getDirectory();
    const dir = await base.getDirectoryHandle(lock, { create: writable() });
    root = await dir.getDirectoryHandle("cache", { create: writable() });
    owner = await dir.getFileHandle("owner", { create: writable() });
  }
  async function mutate<T>(
    fn: (u: { bytes: number; count: number }) => Promise<T>,
  ): Promise<T> {
    checkWrite();
    return navigator.locks.request(lock, { signal }, async () => {
      try {
        if (!usage || (await (await owner.getFile()).text()) !== token) {
          usage = await measure(root);
          checkWrite();
          const writer = await owner.createWritable();
          await writer.write(token);
          await writer.close();
        }
        checkWrite();
        return await fn(usage);
      } catch (e) {
        // A logical quota rejection precedes the write. Browser failures
        // may have partially changed a file and require a fresh measurement.
        if (e !== "quota") usage = undefined;
        throw e;
      }
    });
  }
  class Resource {
    private id: number;
    private live = true;
    constructor(kind: string) {
      this.id = options.resources.add(kind, this, () => {
        this.live = false;
      });
    }
    check() {
      if (!this.live || signal.aborted) fail("bad-descriptor");
    }
    [Symbol.dispose]() {
      if (this.live) options.resources.remove(this.id);
    }
  }
  class DirectoryEntryStream extends Resource {
    constructor(private items: Item[]) {
      super("directory-entry-stream");
    }
    readDirectoryEntry() {
      this.check();
      return this.items.pop();
    }
  }
  function file(entry: Entry): FileHandle {
    if (entry.kind !== "file") fail("is-directory");
    return entry;
  }
  async function readAt(
    handle: FileHandle,
    length: bigint,
    offset: bigint,
  ): Promise<[Uint8Array, boolean]> {
    const start = number(offset),
      n = Number(length > BigInt(CHUNK) ? BigInt(CHUNK) : length);
    const f = await handle.getFile();
    const data = new Uint8Array(await f.slice(start, start + n).arrayBuffer());
    signal.throwIfAborted();
    return [data, start + data.length >= f.size];
  }
  async function change(
    handle: FileHandle,
    offset: bigint | undefined,
    data?: Uint8Array,
  ) {
    return mutate(async (u) => {
      const size = (await handle.getFile()).size;
      const start = offset === undefined ? size : number(offset);
      const end = data ? Math.max(size, start + data.length) : start;
      if (!Number.isSafeInteger(end)) fail("overflow");
      if (end > size && end - size > limit - u.bytes) fail("quota");
      // Dedicated workers can update a range in place. Window OPFS uses
      // swap-on-close. Neither path retains a browser lock across guest calls.
      const h = handle as FileHandle & {
        createSyncAccessHandle?: () => Promise<{
          write(data: Uint8Array, o: { at: number }): number;
          truncate(n: number): void;
          flush(): void;
          close(): void;
        }>;
      };
      if (typeof document === "undefined" && h.createSyncAccessHandle) {
        const access = await h.createSyncAccessHandle();
        try {
          checkWrite();
          if (!data) access.truncate(start);
          else if (access.write(data, { at: start }) !== data.length)
            fail("io");
          access.flush();
        } finally {
          access.close();
        }
      } else {
        const out = await handle.createWritable({
          keepExistingData: end !== 0,
        });
        try {
          checkWrite();
          if (!data) await out.truncate(start);
          else
            await out.write({
              type: "write",
              position: start,
              data: data.slice(),
            });
          checkWrite();
          await out.close();
        } catch (e) {
          await out.abort().catch(() => {});
          throw e;
        }
      }
      u.bytes += end - size;
      return BigInt(data?.length ?? 0);
    });
  }
  class Descriptor extends Resource {
    constructor(
      private entry: Entry,
      private rights: Rights,
      private depth: number,
    ) {
      super("descriptor");
    }
    private dir(write = false): Dir {
      this.check();
      if (this.entry.kind !== "directory") fail("not-directory");
      if (write && !this.rights.mutateDirectory) fail("not-permitted");
      return this.entry;
    }
    private async path(path: string, write = false) {
      let dir = this.dir(write);
      if (!path || path.startsWith("/") || /[\\\0]/.test(path))
        fail("not-permitted");
      if (path.length > 4096) fail("name-too-long");
      const parts = path.split("/").filter((x) => x && x !== ".");
      if (parts.includes("..")) fail("not-permitted");
      const depth = this.depth + parts.length;
      if (depth > MAX_DEPTH || parts.some((p) => p.length > 255))
        fail("name-too-long");
      const name = parts.pop();
      for (const p of parts) dir = await dir.getDirectoryHandle(p);
      const entry = name ? await lookup(dir, name) : dir;
      if (path.endsWith("/") && entry?.kind === "file") fail("not-directory");
      return { dir, name, entry, depth };
    }
    private access(write: boolean) {
      this.check();
      if (!(write ? this.rights.write : this.rights.read))
        fail("bad-descriptor");
      return file(this.entry);
    }
    getFlags() {
      this.check();
      return this.rights;
    }
    getType() {
      this.check();
      return kind(this.entry);
    }
    stat() {
      return result(async () => {
        this.check();
        return stat(this.entry);
      });
    }
    statAt(_: unknown, path: string) {
      return result(async () =>
        stat((await this.path(path)).entry ?? fail("no-entry")),
      );
    }
    openAt(_: unknown, path: string, o: Open, r: Rights) {
      return result(async () => {
        if (o.directory && (o.create || o.truncate || o.exclusive))
          fail("invalid");
        if (r.fileIntegritySync || r.dataIntegritySync || r.requestedWriteSync)
          fail("unsupported");
        if (r.read && !this.rights.read) fail("not-permitted");
        const write = !!(
          r.write ||
          r.mutateDirectory ||
          o.truncate ||
          o.create
        );
        this.dir(write);
        if (write) checkWrite();
        const resolve = async (u?: { count: number }) => {
          const { dir, name, entry, depth } = await this.path(path, write);
          if (o.create && o.exclusive && entry) fail("exist");
          if (entry) {
            if (o.directory && entry.kind !== "directory")
              fail("not-directory");
            if (
              entry.kind === "directory" &&
              (o.truncate || r.write || o.create)
            )
              fail("is-directory");
            return { entry, depth };
          }
          if (!o.create || !name || !u || path.endsWith("/")) fail("no-entry");
          if (u.count >= MAX_ENTRIES) fail("quota");
          checkWrite();
          const created = await dir.getFileHandle(name, { create: true });
          u.count++;
          return { entry: created, depth };
        };
        const { entry, depth } = o.create
          ? await mutate(resolve)
          : await resolve();
        if (o.truncate) await change(file(entry), 0n);
        return new Descriptor(entry, r, depth);
      });
    }
    createDirectoryAt(path: string) {
      return result(() =>
        mutate(async (u) => {
          const { dir, name, entry } = await this.path(path, true);
          if (entry || !name) fail("exist");
          if (u.count >= MAX_ENTRIES) fail("quota");
          checkWrite();
          await dir.getDirectoryHandle(name, { create: true });
          u.count++;
        }),
      );
    }
    private remove(path: string, directory: boolean) {
      return result(() =>
        mutate(async (u) => {
          const { dir, name, entry } = await this.path(path, true);
          if (!name) fail("not-permitted");
          if (!entry) fail("no-entry");
          if (directory !== (entry.kind === "directory"))
            fail(directory ? "not-directory" : "is-directory");
          const size = entry.kind === "file" ? (await entry.getFile()).size : 0;
          checkWrite();
          await dir.removeEntry(name);
          u.count--;
          u.bytes -= size;
        }),
      );
    }
    unlinkFileAt(path: string) {
      return this.remove(path, false);
    }
    removeDirectoryAt(path: string) {
      return this.remove(path, true);
    }
    renameAt(path: string, dest: Descriptor, to: string) {
      return result(() =>
        mutate(async (u) => {
          const src = await this.path(path, true),
            target = await dest.path(to, true);
          if (!src.entry) fail("no-entry");
          if (src.entry.kind === "directory") fail("unsupported");
          const f = file(src.entry) as FileHandle & {
            move?: (d: Dir, n: string) => Promise<void>;
          };
          if (!target.name || !f.move) fail("unsupported");
          if (target.entry && (await f.isSameEntry(target.entry))) return;
          const size = target.entry
            ? (await file(target.entry).getFile()).size
            : 0;
          checkWrite();
          await f.move(target.dir, target.name);
          if (target.entry) {
            u.bytes -= size;
            u.count--;
          }
        }),
      );
    }
    readDirectory() {
      return result(async () => {
        if (!this.rights.read) fail("bad-descriptor");
        const items: Item[] = [];
        for await (const entry of entries(this.dir())) {
          if (items.length >= MAX_ENTRIES) fail("quota");
          items.push({ name: entry.name, type: kind(entry) });
        }
        return new DirectoryEntryStream(items);
      });
    }
    isSameObject(other: Descriptor) {
      this.check();
      other.check();
      return this.entry.isSameEntry(other.entry);
    }
    setSize(size: bigint) {
      return result(async () => {
        await change(this.access(true), size);
      });
    }
    read(length: bigint, offset: bigint) {
      return result(() => readAt(this.access(false), length, offset));
    }
    write(buffer: Uint8Array, offset: bigint) {
      return result(async () => {
        const f = this.access(true);
        return buffer.length ? change(f, offset, buffer.slice(0, CHUNK)) : 0n;
      });
    }
    readViaStream(offset: bigint) {
      return new InputStream(this.access(false), offset);
    }
    writeViaStream(offset: bigint) {
      return new OutputStream(this.access(true), offset);
    }
    appendViaStream() {
      return new OutputStream(this.access(true));
    }
    advise() {
      this.check();
    }
    sync() {
      this.check();
    }
    syncData() {
      this.check();
    }
    setTimes() {
      fail("unsupported");
    }
    setTimesAt() {
      fail("unsupported");
    }
    linkAt() {
      fail("unsupported");
    }
    readlinkAt() {
      fail("unsupported");
    }
    symlinkAt() {
      fail("unsupported");
    }
    metadataHash() {
      fail("unsupported");
    }
    metadataHashAt() {
      fail("unsupported");
    }
  }
  class IOError extends Resource {
    constructor(readonly code: string) {
      super("io-error");
    }
    toDebugString() {
      this.check();
      return this.code;
    }
  }
  function failed(e: unknown): never {
    throw { tag: "last-operation-failed", val: new IOError(codeOf(e)) };
  }
  class InputStream extends Resource {
    constructor(
      private f: FileHandle,
      private offset: bigint,
    ) {
      super("input-stream");
    }
    async read(n: bigint) {
      this.check();
      const [bytes, eof] = await readAt(this.f, n, this.offset).catch(failed);
      if (eof && !bytes.length && n) throw { tag: "closed" };
      this.offset += BigInt(bytes.length);
      return bytes;
    }
    blockingRead(n: bigint) {
      return this.read(n);
    }
    async skip(n: bigint) {
      return BigInt((await this.read(n)).length);
    }
    blockingSkip(n: bigint) {
      return this.skip(n);
    }
    subscribe() {
      this.check();
      return new Pollable(0n);
    }
  }
  class OutputStream extends Resource {
    constructor(
      private f: FileHandle,
      private offset?: bigint,
    ) {
      super("output-stream");
    }
    checkWrite() {
      this.check();
      return BigInt(CHUNK);
    }
    async write(bytes: Uint8Array) {
      this.check();
      if (bytes.length > CHUNK) failed("message-size");
      if (!bytes.length) return;
      const n = await change(this.f, this.offset, bytes.slice()).catch(failed);
      if (this.offset !== undefined) this.offset += n;
    }
    async blockingWriteAndFlush(bytes: Uint8Array) {
      for (let i = 0; i < bytes.length; i += CHUNK)
        await this.write(bytes.subarray(i, i + CHUNK));
    }
    flush() {
      this.check();
    }
    blockingFlush() {
      this.check();
    }
    writeZeroes(n: bigint) {
      if (n > BigInt(CHUNK)) failed("message-size");
      return this.write(new Uint8Array(Number(n)));
    }
    async blockingWriteZeroesAndFlush(n: bigint) {
      if (n > BigInt(limit)) failed("quota");
      while (n > 0n) {
        const size = n > BigInt(CHUNK) ? BigInt(CHUNK) : n;
        await this.writeZeroes(size);
        n -= size;
      }
    }
    async splice(src: InputStream, n: bigint) {
      const bytes = await src.read(n);
      await this.write(bytes);
      return BigInt(bytes.length);
    }
    blockingSplice(src: InputStream, n: bigint) {
      return this.splice(src, n);
    }
    subscribe() {
      this.check();
      return new Pollable(0n);
    }
  }
  return {
    "wasi:filesystem/preopens": {
      async getDirectories(): Promise<[Descriptor, string][]> {
        signal.throwIfAborted();
        const scope = options.restricted ? options.connectedCacheId : options.storageId;
        if (
          !scope ||
          !Number.isSafeInteger(limit) ||
          limit <= 0 ||
          !globalThis.navigator?.storage?.getDirectory ||
          !navigator.locks
        )
          return [];
        try {
          await (mount ??= init(scope));
        } catch {
          mount = undefined;
          return [];
        }
        signal.throwIfAborted();
        return [
          [
            new Descriptor(
              root,
              { read: true, mutateDirectory: writable() },
              0,
            ),
            "/cache",
          ],
        ];
      },
    },
    "wasi:filesystem/types": {
      Descriptor,
      DirectoryEntryStream,
      filesystemErrorCode: (e: IOError) => e.code,
    },
    "wasi:io/error": { Error: IOError },
    "wasi:io/streams": { InputStream, OutputStream },
  };
}
