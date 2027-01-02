export const assetPrefix = "druid-asset:///";

export function packageReader(signal: AbortSignal, bundleBaseUrl?: string) {
  const cache = new Map<string, Promise<ArrayBuffer>>();
  async function load(name: string) {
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
    const response = await fetch(target.href, {
      method: "GET",
      credentials: "omit",
      mode: "cors",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal,
    });
    if (!response.ok) throw Error(`Package asset failed (${response.status})`);
    return response.arrayBuffer();
  }
  signal.addEventListener("abort", () => cache.clear(), { once: true });
  return async (name: string) => {
    signal.throwIfAborted();
    let bytes = cache.get(name);
    if (!bytes) {
      bytes = load(name).catch((error) => {
        if (cache.get(name) === bytes) cache.delete(name);
        throw error;
      });
      // Bound retained whole files across chapter changes.
      if (cache.size >= 16) cache.delete(cache.keys().next().value!);
      cache.set(name, bytes);
    }
    const data = await bytes;
    signal.throwIfAborted();
    // Worker RPC may transfer the returned buffer. Keep the cached data private.
    return new Uint8Array(data.slice(0));
  };
}
