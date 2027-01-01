export const assetPrefix = "druid-asset:///";

export function packageReader(signal: AbortSignal, bundleBaseUrl?: string) {
  const cache = new Map<string, Promise<ArrayBuffer>>();
  async function load(name: string, range?: string) {
    if (!bundleBaseUrl) throw Error("No package asset bundle");
    const base = new URL(bundleBaseUrl);
    if (
      !["https:", "http:"].includes(base.protocol) ||
      base.username ||
      base.password ||
      base.search ||
      base.hash ||
      !base.pathname.endsWith("/")
    )
      throw Error("Invalid package asset base URL");

    // Match Core's bundle paths. Encode each segment before URL resolution.
    const parts = name.split("/");
    if (
      new TextEncoder().encode(name).length > 512 ||
      /[^\p{L}\p{M}\p{N}._~@+ /-]/u.test(name) ||
      parts.some(
        (part) =>
          !part || part !== part.trim() || part === "." || part === "..",
      )
    )
      throw Error("Invalid package asset path");
    const target = new URL(parts.map(encodeURIComponent).join("/"), base);
    let length = 0;
    if (range !== undefined) {
      const match = /^bytes=(\d{1,15})-(\d{1,15})$/.exec(range);
      if (match) length = Number(match[2]) - Number(match[1]) + 1;
      // Leave space for the result envelope in the 16 MiB worker RPC.
      if (length <= 0 || length > 15 * 1024 * 1024)
        throw Error("Invalid package asset range");
    }
    const response = await fetch(target.href, {
      ...(range ? { headers: { Range: range } } : {}),
      method: "GET",
      credentials: "omit",
      mode: "cors",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal,
    });
    if (!response.ok) throw Error(`Package asset failed (${response.status})`);
    if (range !== undefined) {
      const size = response.headers.get("content-length");
      const span = response.headers.get("content-range");
      if (
        response.status !== 206 ||
        Number(size) !== length ||
        (span && !span.startsWith("bytes " + range.slice(6) + "/"))
      ) {
        await response.body?.cancel();
        throw Error("Package asset range unavailable");
      }
    }
    const bytes = await response.arrayBuffer();
    if (length && bytes.byteLength !== length)
      throw Error("Invalid package asset length");
    return bytes;
  }
  signal.addEventListener("abort", () => cache.clear(), { once: true });
  return async (name: string, range?: string) => {
    signal.throwIfAborted();
    // The guest caches verified pack members. Retaining all ranges here
    // would keep an entire campaign in browser memory until disconnect.
    if (range !== undefined) {
      const data = await load(name, range);
      signal.throwIfAborted();
      return new Uint8Array(data);
    }
    let bytes = cache.get(name);
    if (!bytes) {
      bytes = load(name).catch((error) => {
        cache.delete(name);
        throw error;
      });
      cache.set(name, bytes);
    }
    const data = await bytes;
    signal.throwIfAborted();
    // Worker RPC may transfer the returned buffer. Keep the cached data private.
    return new Uint8Array(data.slice(0));
  };
}
