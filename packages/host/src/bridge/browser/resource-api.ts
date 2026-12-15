import type { RpcPeer } from "../worker/rpc";
import { imports } from "./resources";

// WIT resources cannot be structured-cloned. Give each guest its own classes
// and expose only a fixed operation table on the other side of the worker.
const transports = new WeakMap<object, Record<string, unknown>>();
export function expose<T extends object>(
  api: T,
  operations: Record<string, unknown>,
  signal: AbortSignal,
): T {
  transports.set(api, imports(operations, signal));
  return api;
}
export function transport(api: Record<string, unknown>) {
  return transports.get(api) ?? api;
}
export type Operations<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => infer R
    ? (...args: A) => Promise<Awaited<R>>
    : never;
};
export function remoteOps<T>(rpc: RpcPeer, namespace: string): Operations<T> {
  return new Proxy({} as Operations<T>, {
    get:
      (_, method: string) =>
      (...args: unknown[]) =>
        rpc.call([namespace, method], args).catch((error) => {
          throw error instanceof Error ? error.message : String(error);
        }),
  });
}
export function localOps<T extends object>(
  ops: T,
  signal: AbortSignal,
): Operations<T> {
  const checked = imports(ops, signal);
  return Object.fromEntries(
    Object.entries(checked).map(([name, fn]) => [
      name,
      async (...args: unknown[]) => fn(...args),
    ]),
  ) as Operations<T>;
}
export class Lease implements Disposable {
  #released = false;
  constructor(
    private readonly handle: number,
    private readonly release: (handle: number) => Promise<void>,
  ) {}
  get key() {
    if (this.#released) throw "Resource dropped";
    return this.handle;
  }
  [Symbol.dispose]() {
    if (this.#released) return;
    this.#released = true;
    // Session teardown independently releases every outstanding resource.
    void this.release(this.handle).catch(() => {});
  }
}
// jco declares host-created resources with a private zero-argument constructor.
// Check their public instance API without requiring a guest constructor.
export type ResourceImports<T> = {
  [K in keyof T]: T[K] extends (...args: any[]) => unknown
    ? T[K]
    : T[K] extends { prototype: infer P extends Disposable }
      ? { prototype: P }
      : T[K];
};
