import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
const host = fileURLToPath(
  new URL("../runtime/target/debug/druid-entity-host", import.meta.url),
);
export async function connect(bytes, validateClient = false) {
  if (!bytes.length || bytes.length > 4194304) throw Error("Behavior size");
  const child = spawn(
    process.env.DRUID_ENTITY_HOST || host,
    validateClient ? ["--client"] : [],
    { stdio: ["pipe", "pipe", "pipe"] },
  );
  let pending,
    reason = "",
    stopped = false;
  const close = (e = Error("Entity worker closed")) => {
    if (stopped) return;
    stopped = true;
    child.kill("SIGKILL");
    if (pending) {
      clearTimeout(pending.timer);
      pending.reject(e);
      pending = null;
    }
  };
  child.on("error", close);
  child.stdin.on("error", close);
  child.stderr.on("data", (d) => (reason = (reason + d).slice(-512)));
  child.on("exit", () => close(Error(reason || "Entity host exited")));
  child.stdout.on("data", (chunk) => {
    if (!pending || chunk.length + pending.offset > pending.buf.length)
      return close(Error("Invalid entity reply"));
    chunk.copy(pending.buf, pending.offset);
    pending.offset += chunk.length;
    if (pending.offset === pending.buf.length) {
      const p = pending;
      pending = null;
      clearTimeout(p.timer);
      p.resolve(p.buf);
    }
  });
  const call = (input, n, timeout) =>
    new Promise((resolve, reject) => {
      if (pending || stopped) return reject(Error("Entity host unavailable"));
      pending = {
        buf: Buffer.alloc(n),
        offset: 0,
        resolve,
        reject,
        timer: setTimeout(() => close(Error("Behavior timeout")), timeout),
      };
      child.stdin.write(input);
    });
  const frame = Buffer.alloc(4 + bytes.length);
  frame.writeUInt32LE(bytes.length);
  frame.set(bytes, 4);
  if (String(await call(frame, 4, 5000)) !== "RDY1") {
    close();
    throw Error("Invalid entity worker");
  }
  return {
    close,
    async process(rows) {
      if (!rows.length) return [];
      if (rows.length > 512) throw Error("Behavior batch limit");
      const buf = Buffer.alloc(4 + 16 * rows.length);
      buf.writeUInt32LE(rows.length);
      rows.forEach((row, i) =>
        row.forEach((v, j) => buf.writeUInt32LE(v, 4 + 16 * i + 4 * j)),
      );
      const result = await call(buf, 8 * rows.length, 250);
      return rows.map((_, i) => ({
        state: result.readUInt32LE(i * 8),
        command: result[i * 8 + 4],
        value: result.readUIntLE(i * 8 + 5, 3),
      }));
    },
  };
}
