import { expect, it, vi } from "vitest";
import { createAnimation } from "./animation";

it("parks frames during checkpointing and cancels them on disposal", async () => {
  const controller = new AbortController();
  const cancel = vi.fn();
  let deliver!: (time: number) => void;
  const request = vi.fn((callback: (time: number) => void) => {
    deliver = callback;
    return cancel;
  });
  const clock = createAnimation(controller.signal, request);
  const delivered = vi.fn();
  const first = clock.nextFrame();
  void first.then(delivered, () => {});
  clock.pause();
  expect(cancel).toHaveBeenCalledOnce();
  deliver(12);
  await Promise.resolve();
  expect(delivered).not.toHaveBeenCalled();
  const second = clock.nextFrame();
  expect(request).toHaveBeenCalledOnce();
  const rejected = Promise.all([
    expect(first).rejects.toThrow("disposed"),
    expect(second).rejects.toThrow("disposed"),
  ]);
  controller.abort(new Error("disposed"));
  await rejected;
});

it("delivers active frames and rejects new calls after disposal", async () => {
  const controller = new AbortController();
  let deliver!: (time: number) => void;
  const clock = createAnimation(controller.signal, (callback) => {
    deliver = callback;
    return () => {};
  });
  const frame = clock.nextFrame();
  deliver(42);
  await expect(frame).resolves.toBe(42);
  controller.abort(new Error("disposed"));
  await expect(clock.nextFrame()).rejects.toThrow("disposed");
});
