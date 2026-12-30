import { createWebSocketImports } from "./browser/websocket";
import { prepareWasm, type PreparedWasm } from "./component";
import type { CanvasBridgeSession } from "./session";

// JCO strips versions from import keys, but retains them on exports.
export const connections = "druid:apps/connections";
export interface Contract {
  name: string;
  digest: string;
  methods: string[];
}
export interface Provider {
  appId: string;
  name: string;
  revision: string;
  wasmUrl: string;
  bundleBaseUrl: string;
  digest: string;
}
export interface ConnectionHost {
  contracts: Contract[] | ((signal: AbortSignal) => Promise<Contract[]>);
  discover(contract: Contract, signal: AbortSignal): Promise<Provider[]>;
  confirm(provider: Provider, name: string): Promise<boolean>;
}
export type Surface = {
  provider: Provider;
  prepared: PreparedWasm;
  signal: AbortSignal;
  ready: (client: CanvasBridgeSession) => void;
  fail: (cause: unknown) => void;
  rect?: { left: number; top: number; width: number; height: number };
};
type Slot = {
  controller: AbortController;
  surface?: Surface;
  client?: CanvasBridgeSession;
};
function cancellable<T>(signal: AbortSignal, work: Promise<T>) {
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject("Disconnected");
    if (signal.aborted) return stop();
    signal.addEventListener("abort", stop, { once: true });
    work
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", stop));
  });
}

// Hosts provide trusted revision metadata. Guests never supply URLs or method lists.
export function connectionImports(
  host: ConnectionHost & { contracts: Contract[] },
  signal: AbortSignal,
  render: (name: string, surface?: Surface, focus?: boolean) => void,
) {
  const slots = new Map<string, Slot>();
  const contracts = new Map(host.contracts.map((c) => [c.name, c]));
  function contract(name: string) {
    signal.throwIfAborted();
    const c = contracts.get(name);
    if (!c) throw "Interface is not imported";
    return c;
  }
  function close(name: string, slot = slots.get(name)) {
    if (!slot || slots.get(name) !== slot) return;
    slots.delete(name);
    slot.controller.abort();
    render(name);
  }
  signal.addEventListener(
    "abort",
    () => {
      for (const name of slots.keys()) close(name);
    },
    { once: true },
  );
  const api = {
    async discover(name: string) {
      return (await host.discover(contract(name), signal)).map(
        ({ appId, name, revision }) => ({ appId, name, revision }),
      );
    },
    async connect(name: string, appId: string) {
      const c = contract(name);
      if (slots.has(name)) throw "Already connected or connecting";
      const slot: Slot = { controller: new AbortController() };
      slots.set(name, slot);
      const child = slot.controller.signal;
      try {
        const lookup = async () =>
          (await host.discover(c, child)).find((p) => p.appId === appId);
        const provider = await lookup();
        child.throwIfAborted();
        if (!provider || !(await host.confirm(provider, name)))
          throw "Connection denied";
        if ((await lookup())?.revision !== provider.revision)
          throw "Provider changed";
        const prepared = await prepareWasm(provider.wasmUrl, child);
        const hash = new Uint8Array(
          await crypto.subtle.digest("SHA-256", new Uint8Array(prepared.bytes)),
        );
        if (
          Array.from(hash, (n) => n.toString(16).padStart(2, "0")).join("") !==
            provider.digest ||
          prepared.mode !== "canvas" ||
          prepared.imports?.includes(connections)
        )
          throw "Invalid provider";
        child.throwIfAborted();
        slot.client = await cancellable(
          child,
          new Promise<CanvasBridgeSession>((resolve, reject) => {
            slot.surface = {
              provider,
              prepared,
              signal: child,
              ready: resolve,
              fail(cause) {
                reject(cause);
                close(name, slot);
              },
            };
            render(name, slot.surface);
          }),
        );
      } catch (e) {
        close(name, slot);
        throw String(e);
      }
    },
    async disconnect(name: string) {
      contract(name);
      close(name);
    },
    async viewport(
      name: string,
      left: number,
      top: number,
      width: number,
      height: number,
      focus: boolean,
    ) {
      const slot = slots.get(name);
      if (!slot?.surface || !slot.client) throw "Disconnected";
      slot.surface = { ...slot.surface, rect: { left, top, width, height } };
      render(name, slot.surface, focus);
    },
  };
  const imports: Record<string, Record<string, unknown>> = {
    [connections]: api,
  };
  for (const { name, methods } of contracts.values()) {
    if (
      /^(wasi:|druid:(?:apps|openui|platform|account|browser|internal)\/)/.test(
        name,
      )
    )
      throw new Error("Reserved interface");
    const key = name.split("@")[0]!;
    if (Object.hasOwn(imports, key)) throw new Error("Ambiguous import");
    imports[key] = Object.fromEntries(
      methods.map((method) => [
        method,
        async (...args: unknown[]) => {
          const slot = slots.get(name);
          if (!slot?.client?.invoke) throw "Disconnected";
          try {
            return await cancellable(
              slot.controller.signal,
              slot.client.invoke(name, method, args),
            );
          } catch (e) {
            throw String(e);
          }
        },
      ]),
    );
  }
  return imports;
}

// Connected games run without the parent App's account or network authority.
export function providerImports(signal: AbortSignal) {
  const denySocial = async () => {
    throw "Social features unavailable in editor";
  };
  return {
    ...createWebSocketImports(signal, async () => {
      throw new Error("Network unavailable in editor");
    }),
    "druid:platform/api": {
      getViewer: async () => ({ signedIn: false }),
    },
    "druid:account/social": {
      setActivity: denySocial,
      clearActivity: denySocial,
      nextJoin: denySocial,
    },
  };
}
