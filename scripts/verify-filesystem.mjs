import { chromium } from "playwright";
import { createServer } from "vite";

const server = await createServer({
  configFile: false,
  server: { host: "127.0.0.1", port: 0 },
  plugins: [
    {
      name: "test-root",
      configureServer(s) {
        s.middlewares.use((req, res, next) =>
          req.url === "/" ? res.end("<!doctype html>") : next(),
        );
      },
    },
  ],
});
await server.listen();
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL });
try {
  const page = await browser.newPage();
  await page.goto(server.resolvedUrls.local[0]);
  console.log(
    await page.evaluate(async () => {
      const { createWasi } =
        await import("/packages/host/src/bridge/capabilities/wasi.ts");
      const assert = (cond, msg) => {
        if (!cond) throw Error(msg);
      };
      const rejects = async (p, code) => {
        try {
          await p;
        } catch (e) {
          if (e === code) return;
          throw e;
        }
        throw Error("expected " + code);
      };
      const ctl = new AbortController();
      const mount = async (storageId, extra = {}) => {
        const w = createWasi(ctl.signal, {
          storageId,
          maxFilesystemBytes: 12,
          ...extra,
        });
        const dirs = await w["wasi:filesystem/preopens"].getDirectories();
        if (dirs.length) assert(dirs[0][1] === "/cache", "path");
        return dirs[0]?.[0];
      };
      assert(
        !(await mount()) &&
          !(await mount("guest", { restricted: true })) &&
          !(await mount("guest", { maxFilesystemBytes: 0 })),
        "scope",
      );
      const MiB = 1024 ** 2;
      const defaults = await mount("defaults", {
        maxFilesystemBytes: undefined,
      });
      const big = await defaults.openAt(
        {},
        "large",
        { create: true },
        { write: true, read: true },
      );
      const data = new Uint8Array(4 * MiB + 1);
      data[4 * MiB - 1] = 123;
      assert((await big.write(data, 0n)) === BigInt(4 * MiB), "4 MiB write");
      const [chunk] = await big.read(BigInt(data.length), 0n);
      assert(chunk.length === 4 * MiB && chunk.at(-1) === 123, "4 MiB read");
      // Check the 64-bit quota boundary without allocating a multi-GiB file.
      await rejects(big.setSize(2n ** 32n + 1n), "quota");
      const store = createWasi(ctl.signal, { storageId: "defaults" })[
        "wasi:keyvalue/store"
      ].open("default");
      async function rejectSave(key, size, reason) {
        try {
          await store.set(key, new Uint8Array(size));
        } catch (e) {
          if (e.tag === "other" && e.val.includes(reason)) return;
          throw e;
        }
        throw Error("expected " + reason);
      }
      await rejectSave("x", 8 * MiB + 1, "value");
      for (let i = 0; i < 8; i++)
        await store.set(String(i), new Uint8Array(8 * MiB - (i === 7 ? 8 : 0)));
      await rejectSave("8", 1, "quota");
      await store.set("0", Uint8Array.of(42));
      await store.set("8", Uint8Array.of(7));
      assert((await store.get("0"))[0] === 42, "overwrite at quota");
      const a = await mount("a"),
        b = await mount("b");
      const create = { create: true, exclusive: true },
        rw = { read: true, write: true };
      for (const name of [
        "../owner",
        "/cache",
        "foo/../owner",
        "foo\\bar",
        "x\0y",
      ])
        await rejects(a.openAt({}, name, create, rw), "not-permitted");
      await a.createDirectoryAt("models");
      const f = await a.openAt({}, "models/mesh", create, rw);
      await rejects(a.openAt({}, "models/mesh", create, rw), "exist");
      await rejects(b.statAt({}, "models"), "no-entry");
      const bytes = Uint8Array.of(0, 255, 1, 128);
      await f.write(bytes, 0n);
      await f.appendViaStream().blockingWriteAndFlush(bytes);
      const input = f.readViaStream(2n);
      assert((await input.blockingRead(4n)).join() === "1,128,0,255", "stream");
      const other = await mount("a");
      const g = await other.openAt({}, "other", create, rw);
      await g.setSize(4n);
      await rejects(f.write(bytes, 8n), "quota");
      await rejects(g.write(bytes, 100000000n), "quota");
      await g.setSize(0n);
      await f.write(bytes, 8n);
      assert((await f.stat()).size === 12n, "quota recovery");
      const d = await a.openAt(
        {},
        "models",
        { directory: true },
        { read: true },
      );
      await rejects(d.unlinkFileAt("mesh"), "not-permitted");
      assert(
        (await d.readDirectory()).readDirectoryEntry().name === "mesh",
        "listing",
      );
      const readonly = await mount("a", { allowWrite: () => false });
      await rejects(readonly.openAt({}, "other", {}, rw), "not-permitted");
      const read = await readonly.openAt({}, "models/mesh", {}, { read: true });
      await rejects(read.write(bytes, 0n), "bad-descriptor");
      assert((await read.read(4n, 8n))[0].join() === bytes.join(), "retained");
      read[Symbol.dispose]();
      await rejects(read.stat(), "bad-descriptor");
      await rejects(a.removeDirectoryAt("models"), "not-empty");
      await a.unlinkFileAt("models/mesh");
      await a.removeDirectoryAt("models");
      ctl.abort();
      await rejects(g.stat(), "bad-descriptor");
      return "OPFS scope, paths, rights, streams, multi-session quota and teardown passed";
    }),
  );
} finally {
  await browser.close();
  await server.close();
}
