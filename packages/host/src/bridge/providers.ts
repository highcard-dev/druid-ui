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
type Mode = "artifact" | "canvas";
type Payload =
  | { tag: "bytes"; val: Uint8Array }
  | { tag: "json" | "text"; val: string }
  | { tag: "empty" };
const limit = 1024 * 1024;
function size(value: Payload) {
  if (value.tag === "empty") return 0;
  if (value.tag === "bytes" && value.val instanceof Uint8Array)
    return value.val.byteLength;
  if (
    (value.tag === "text" || value.tag === "json") &&
    typeof value.val === "string"
  )
    return new TextEncoder().encode(value.val).length;
  throw "Invalid provider value";
}
type Slot = {
  mode: Mode;
  identity?: { appId: string; revision: string; digest: string };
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
  return {
    async connectAt(
      app: string,
      revision: string,
      api: string,
      signature: string,
      mode: Mode,
    ) {
      signal.throwIfAborted();
      const latest = revision === "latest";
      if (
        !host.providerBaseUrl ||
        !uuid.test(app) ||
        (!latest && !uuid.test(revision)) ||
        !/^[a-f0-9]{64}$/.test(signature) ||
        (mode !== "artifact" && mode !== "canvas") ||
        !api ||
        api.length > 512 ||
        /^(wasi:|druid:(apps|openui|platform|account|browser|internal)\/)/.test(
          api,
        )
      )
        throw "Invalid provider reference";
      if (ancestors.includes(app) || ancestors.length >= 3)
        throw "Provider cycle or depth exceeded";
      for (const [id, slot] of slots) {
        if (slot.app !== app || slot.api !== api || slot.mode !== mode)
          continue;
        if (slot.revision !== revision || !slot.identity)
          throw "Provider already opening or conflicting";
        if (slot.signature !== signature) throw "Provider signature mismatch";
        slot.refs++;
        return id;
      }
      if (slots.size >= 16 || next > 0xffffffff) throw "Provider limit";
      const id = next++;
      const slot: Slot = {
        app,
        mode,
        revision,
        api,
        signature,
        controller: new AbortController(),
        refs: 1,
      };
      slots.set(id, slot);
      const name = api.split("@")[0]!;
      let initial: RecordWithExports | undefined;
      const lookup = async (child: AbortSignal) => {
        const endpoint = new URL(
          app + "/provider" + (latest ? "" : "?revision=" + revision),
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
          !uuid.test(p.revision) ||
          (!latest && p.revision !== revision) ||
          !/^[a-f0-9]{64}$/.test(p.digest) ||
          !p.exports.some(
            (c) =>
              c.name === api &&
              c.digest === signature &&
              Array.isArray(c.methods),
          )
        )
          throw "Incompatible provider";
        if (
          initial &&
          (initial.revision !== p.revision ||
            initial.digest !== p.digest ||
            initial.wasmUrl !== p.wasmUrl ||
            initial.bundleBaseUrl !== p.bundleBaseUrl)
        )
          throw "Provider changed";
        initial = p;
        return p;
      };
      try {
        const child = slot.controller.signal;
        const provider = await lookup(child);
        child.throwIfAborted();
        const contract = provider.exports.find(
          (c) => c.name === api && c.digest === signature,
        )!;
        const identity = {
          appId: app,
          revision: provider.revision,
          digest: provider.digest,
        };
        if (mode === "artifact") {
          if (!(await host.confirm(provider, api))) throw "Connection denied";
          await lookup(child);
          child.throwIfAborted();
          slot.identity = identity;
          return id;
        }
        if (!contract.methods.length) throw "No portable Canvas methods";
        let first = true;
        const bridge = connectionImports(
          {
            contracts: [contract],
            discover: async (_, signal) => {
              if (first) {
                first = false;
                return [provider];
              }
              const checked = await lookup(signal);
              if (
                !checked.exports.some(
                  (c) =>
                    c.name === api &&
                    c.digest === signature &&
                    JSON.stringify(c.methods) ===
                      JSON.stringify(contract.methods),
                )
              )
                throw "Provider changed";
              return [checked];
            },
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
        slot.identity = identity;
        return id;
      } catch (error) {
        drop(id);
        throw String(error);
      }
    },
    async inspect(id: number) {
      const identity = slots.get(id)?.identity;
      if (!identity) throw "Disconnected";
      return { ...identity };
    },
    async invoke(
      id: number,
      method: string,
      args: Payload[],
    ): Promise<Payload> {
      const methods = slots.get(id)?.methods;
      if (
        !methods ||
        !Object.hasOwn(methods, method) ||
        typeof methods[method] !== "function"
      )
        throw "Disconnected or unsupported provider method";
      if (
        !Array.isArray(args) ||
        args.length > 128 ||
        args.reduce((n, a) => n + size(a), 0) > limit
      )
        throw "Provider arguments exceed limit";
      const values = args.map((a) =>
        a.tag === "empty"
          ? undefined
          : a.tag === "json"
            ? JSON.parse(a.val)
            : a.val,
      );
      const result = await methods[method](...values);
      const payload: Payload =
        result === undefined
          ? { tag: "empty" }
          : result instanceof Uint8Array
            ? { tag: "bytes", val: result }
            : typeof result === "string"
              ? { tag: "text", val: result }
              : { tag: "json", val: JSON.stringify(result) };
      if (size(payload) > limit) throw "Provider result exceeds limit";
      return payload;
    },
    async release(id: number) {
      const slot = slots.get(id);
      if (!slot?.identity) throw "Disconnected";
      if (--slot.refs === 0) drop(id);
    },
  };
}
