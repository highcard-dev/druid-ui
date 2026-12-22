/**
 * JCO 0.23 polls suspended threads every 10 ms. Wake the idle poll when
 * a waitable receives an event, after its producer's microtasks have drained.
 * Keep JCO's readiness checks, lock handling and one-resume-per-task rule.
 * The idle timer still covers predicates without an event (e.g. cancellation).
 * This transform is scoped to one generated instantiate function.
 */
export function scheduleOnReady(source: string): string {
  if (!source.includes("async runTickLoop()")) return source;
  const event = "this.#pendingEventFn = fn;";
  if (!source.includes(event)) return source;
  const start = source.indexOf("async runTickLoop()");
  const end = source.indexOf("tick() {", start);
  const loop = source.slice(start, end);
  const wait = "await new Promise((resolve) => setTimeout(resolve, delay));";
  if (
    !loop.includes(wait) ||
    !loop.includes("}, 10);") ||
    !source.includes("const ASYNC_STATE = new Map();")
  ) {
    throw new Error("Unrecognized JCO async scheduler");
  }
  return source
    .replace(loop, () =>
      loop.replace("}, 10);", "}, 0);").replace(
        wait,
        `await new Promise((resolve) => {
        if (!delay) { setTimeout(resolve, 0); return; }
        const finish = () => {
          druidIdleWaits.delete(wake);
          resolve();
        };
        const timer = setTimeout(finish, delay);
        const wake = () => {
          clearTimeout(timer);
          druidIdleWaits.delete(wake);
          setTimeout(resolve, 0);
        };
        druidIdleWaits.add(wake);
      });`,
      ),
    )
    .replace(
      "const ASYNC_STATE = new Map();",
      "$&\n  const druidIdleWaits = new Set();",
    )
    .replace(event, "$&\n        for (const wake of druidIdleWaits) wake();");
}
