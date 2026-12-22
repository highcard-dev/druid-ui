import { expect, it, vi } from "vitest";
import { scheduleOnReady } from "./scheduler";

it("leaves non-async code intact", () => {
  const source = "export function instantiate() {}";
  expect(scheduleOnReady(source)).toBe(source);
});
it("rejects unexpected scheduler shapes instead of producing partial edits", () => {
  expect(() =>
    scheduleOnReady("async runTickLoop() { this.#pendingEventFn = fn; }"),
  ).toThrow("Unrecognized");
});
it("coalesces repeated events, retains the idle fallback and isolates instances", async () => {
  vi.useFakeTimers();
  try {
    const source = `const ASYNC_STATE = new Map();
 class State {
 #pendingEventFn;
 notify(fn){this.#pendingEventFn = fn;}
 async runTickLoop(){
 setTimeout(async () => {
 const delay=10;
 await new Promise((resolve) => setTimeout(resolve, delay));
 this.tick();
 }, 10);
 }
 tick() {this.count++}
 count=0;
 }
 return new State();`;
    const create = new Function(scheduleOnReady(source));
    const a = create(),
      b = create();
    a.runTickLoop();
    b.runTickLoop();
    await vi.advanceTimersByTimeAsync(1);
    a.notify(() => {});
    a.notify(() => {});
    await vi.advanceTimersByTimeAsync(1);
    expect([a.count, b.count]).toEqual([1, 0]);
    await vi.advanceTimersByTimeAsync(20);
    expect([a.count, b.count]).toEqual([1, 1]);
  } finally {
    vi.useRealTimers();
  }
});
