/** Host-owned package manifest. Only the logical path is supplied by the guest. */
export type PackageAssets = Readonly<
  Record<
    string,
    {
      /** Immutable, versioned HTTP(S) URL selected by the host. */
      url: string;
      /** SHA-256 subresource integrity value, including the sha256- prefix. */
      integrity: string;
    }
  >
>;

export const assetPrefix = "druid-asset:///";

export function packageReader(signal: AbortSignal, assets: PackageAssets = {}) {
  const available = new Map(
    Object.entries(assets).map(([name, entry]) => [name, { ...entry }]),
  );
  const cache = new Map<string, Promise<ArrayBuffer>>();
  async function load({ url, integrity }: PackageAssets[string]) {
    const target = new URL(url, location.href);
    if (
      !["https:", "http:"].includes(target.protocol) ||
      target.username ||
      target.password ||
      !/^sha256-[A-Za-z0-9+/]{43}=$/.test(integrity)
    )
      throw Error("Invalid package asset descriptor");
    const response = await fetch(target.href, {
      method: "GET",
      credentials: "omit",
      mode: "cors",
      redirect: "error",
      referrerPolicy: "no-referrer",
      cache: "force-cache",
      integrity,
      signal,
    });
    if (!response.ok) throw Error(`Package asset failed (${response.status})`);
    return response.arrayBuffer();
  }
  signal.addEventListener("abort", () => cache.clear(), { once: true });
  return async (name: string) => {
    signal.throwIfAborted();
    const entry = available.get(name);
    if (
      !entry ||
      !name ||
      name.split("/").some((part) => !part || part === "." || part === "..") ||
      /[\\%?#\x00-\x1f]/.test(name)
    )
      throw Error("Unknown package asset");
    let bytes = cache.get(name);
    if (!bytes) {
      bytes = load(entry).catch((error) => {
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
