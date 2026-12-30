import type { AdditionalImports } from "./component";

type Factory = (signal: AbortSignal) => Record<string, unknown>;
type Registry = Record<string, { provide: Factory; denied?: Factory }>;
export type Execution = "standalone" | "connected";

// Only explicitly registered denials can cross into a connected instance.
// An unregistered import map or legacy factory belongs to its owner alone.
const registrations = new WeakSet<object>();

export function defineCapabilities(registry: Registry) {
  function initialize(
    signal: AbortSignal,
    execution: Execution = "standalone",
  ) {
    signal.throwIfAborted();
    const result: Record<string, Record<string, unknown>> = Object.create(null);
    for (const [name, capability] of Object.entries(registry)) {
      const factory =
        execution === "standalone" ? capability.provide : capability.denied;
      if (factory) result[name] = factory(signal);
    }
    return result;
  }
  registrations.add(initialize);
  return initialize;
}

export function instanceImports(
  source: AdditionalImports | undefined,
  execution: Execution,
) {
  if (execution === "standalone") return source;
  if (!source || !registrations.has(source)) return;
  const initialize = source as ReturnType<typeof defineCapabilities>;
  return (signal: AbortSignal) => initialize(signal, execution);
}

export async function denyAccess(): Promise<never> {
  throw "Access denied";
}
