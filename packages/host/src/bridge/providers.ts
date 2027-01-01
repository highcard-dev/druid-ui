import {
  connectionImports,
  connections,
  type ConnectionHost,
  type Contract,
  type Provider,
  type Surface,
} from "./connections";

export const providers = "druid:apps/providers";
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
type RecordWithExports = Provider & { exports: Contract[] };
type Slot = {
  app: string;
  revision: string;
  api: string;
  signature: string;
  controller: AbortController;
  methods?: Record<string, unknown>;
  refs: number;
};

export function providerImports(
  host: Pick<ConnectionHost, "confirm" | "providerBaseUrl">,
  ancestors: readonly string[],
  signal: AbortSignal,
  render: (key: string, surface?: Surface) => void,
) {
  const slots = new Map<number, Slot>();
  let next = 1;
  function drop(id: number) {
    const slot = slots.get(id);
    if (!slot) return;
    slots.delete(id);
    slot.controller.abort();
  }
  signal.addEventListener(
    "abort",
    () => {
      for (const id of slots.keys()) drop(id);
    },
    { once: true },
  );
  async function invoke(id: number, method: string, args: unknown[]) {
    signal.throwIfAborted();
    const fn = slots.get(id)?.methods?.[method];
    if (typeof fn !== "function")
      throw "Disconnected or unsupported provider method";
    return fn(...args);
  }
  return {
    async connectAt(
      app: string,
      revision: string,
      api: string,
      signature: string,
    ) {
      signal.throwIfAborted();
      if (
        !host.providerBaseUrl ||
        !uuid.test(app) ||
        !uuid.test(revision) ||
        !/^[a-f0-9]{64}$/.test(signature) ||
        !/^druid:content\/(level|entity|asset)-provider@0\.1\.0$/.test(api)
      )
        throw "Invalid provider reference";
      if (ancestors.includes(app) || ancestors.length >= 3)
        throw "Provider cycle or depth exceeded";
      for (const [id, slot] of slots) {
        if (slot.app !== app) continue;
        if (slot.revision !== revision || slot.api !== api || !slot.methods)
          throw "Provider already opening or conflicting";
        if (slot.signature !== signature) throw "Provider signature mismatch";
        slot.refs++;
        return id;
      }
      if (slots.size >= 16 || next > 0xffffffff) throw "Provider limit";
      const id = next++;
      const slot: Slot = {
        app,
        revision,
        api,
        signature,
        controller: new AbortController(),
        refs: 1,
      };
      slots.set(id, slot);
      const name = api.split("@")[0]!;
      const methods = api.startsWith("druid:content/entity-provider@")
        ? ["describe", "processBatch"]
        : ["describe"];
      const contract = { name: api, digest: signature, methods };
      let initial: Provider | undefined;
      const lookup = async (_contract: Contract, child: AbortSignal) => {
        const endpoint = new URL(
          app + "/provider?revision=" + revision,
          host.providerBaseUrl,
        );
        const response = await fetch(endpoint, {
          signal: child,
          credentials: "omit",
          redirect: "error",
          cache: "no-store",
        });
        if (!response.ok) throw "Provider unavailable";
        const p = (await response.json()) as RecordWithExports;
        if (
          p.appId !== app ||
          p.revision !== revision ||
          !p.exports.some(
            (c) =>
              c.name === api &&
              c.digest === signature &&
              methods.every((m) => c.methods.includes(m)),
          )
        )
          throw "Incompatible provider";
        if (
          initial &&
          (initial.digest !== p.digest ||
            initial.wasmUrl !== p.wasmUrl ||
            initial.bundleBaseUrl !== p.bundleBaseUrl)
        )
          throw "Provider changed";
        initial = p;
        return [p];
      };
      try {
        const bridge = connectionImports(
          {
            contracts: [contract],
            discover: lookup,
            confirm: (p, n) => host.confirm(p, n),
          },
          slot.controller.signal,
          (_, surface) => {
            render("provider-" + id, surface);
            if (!surface) drop(id);
          },
        );
        await (
          bridge[connections]!.connect as (
            api: string,
            id: string,
          ) => Promise<void>
        )(api, app);
        slot.controller.signal.throwIfAborted();
        slot.methods = bridge[name]!;
        return id;
      } catch (error) {
        drop(id);
        throw String(error);
      }
    },
    async describe(id: number) {
      const value = await invoke(id, "describe", []);
      if (
        typeof value !== "string" ||
        new TextEncoder().encode(value).length > 65536
      )
        throw "Invalid provider descriptor";
      return value;
    },
    async processBatch(id: number, payload: Uint8Array) {
      if (!(payload instanceof Uint8Array) || payload.length > 1048576)
        throw "Invalid provider batch";
      const value = await invoke(id, "processBatch", [payload]);
      if (!(value instanceof Uint8Array) || value.length > 1048576)
        throw "Invalid provider result";
      return value;
    },
    async release(id: number) {
      const slot = slots.get(id);
      if (!slot?.methods) throw "Disconnected";
      if (--slot.refs === 0) drop(id);
    },
  };
}
