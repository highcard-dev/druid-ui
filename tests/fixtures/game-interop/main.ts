import { delayed } from "test:druid-interop/host";
import { now as wallNow } from "wasi:clocks/wall-clock@0.2.8";
import { now, subscribeDuration } from "wasi:clocks/monotonic-clock@0.2.8";
import { getRandomBytes } from "wasi:random/random@0.2.8";
import { open } from "wasi:keyvalue/store@0.2.0-draft2";

async function init() {
  const bucket = open("default");
  const expected = Uint8Array.of(0, 255, 42);
  bucket.set("save", expected);
  const actual = bucket.get("save");
  if (String(actual) !== String(expected)) throw "storage mismatch";
  if (!bucket.exists("save")) throw "missing save";
  if (!bucket.listKeys(undefined).keys.includes("save")) throw "missing key";
  bucket.set("scratch", expected);
  bucket.delete("scratch");
  if (bucket.get("scratch") != null) throw "delete failed";
  if (wallNow().seconds === 0n) throw "invalid wall clock";
  const before = now();
  const timer = subscribeDuration(20_000_000n);
  timer.block();
  if (now() - before < 20_000_000n) throw "early timer";
  if (getRandomBytes(16n).length !== 16) throw "invalid random bytes";
  return await delayed("ready 🌳");
}

async function handleAction(value: string) {
  return await delayed(value);
}

export const client = { init, handleAction };
