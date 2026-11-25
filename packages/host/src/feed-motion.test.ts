import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FeedMotion } from "./feed-motion";
beforeEach(() =>
  vi.useFakeTimers({
    toFake: ["performance", "requestAnimationFrame", "cancelAnimationFrame"],
  }),
);
afterEach(() => vi.useRealTimers());
function fixture(index = 1) {
  const viewport = document.createElement("div");
  Object.defineProperty(viewport, "clientHeight", {
    value: 800,
    configurable: true,
  });
  const commit = vi.fn();
  const motion = new FeedMotion(viewport, 3, index, commit);
  return { viewport, commit, motion };
}
it("moves the card by exactly the pointer displacement and keeps its guest until settled", async () => {
  const { viewport, commit, motion } = fixture();
  motion.begin();
  motion.drag(-120);
  expect(viewport.scrollTop).toBe(920);
  expect(commit).not.toHaveBeenCalled();
  motion.drag(-240);
  expect(viewport.scrollTop).toBe(1040);
  motion.release(-240);
  expect(viewport.scrollTop).toBe(1040);
  expect(commit).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(140);
  expect(viewport.scrollTop).toBeGreaterThan(1040);
  expect(viewport.scrollTop).toBeLessThan(1600);
  expect(commit).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(160);
  expect(viewport.scrollTop).toBe(1600);
  expect(commit).toHaveBeenCalledExactlyOnceWith(2);
});
it("returns short or cancelled drags without changing games, and bounds edge gestures", async () => {
  const { viewport, commit, motion } = fixture();
  motion.begin();
  motion.drag(240);
  motion.release(240, true);
  await vi.advanceTimersByTimeAsync(300);
  expect(viewport.scrollTop).toBe(800);
  expect(commit).not.toHaveBeenCalled();
  motion.begin();
  motion.drag(-15);
  motion.release(-15);
  await vi.advanceTimersByTimeAsync(300);
  expect(viewport.scrollTop).toBe(800);
  expect(commit).not.toHaveBeenCalled();
  motion.goTo(0, false);
  commit.mockClear();
  motion.begin();
  motion.drag(500);
  expect(viewport.scrollTop).toBe(0);
  motion.release(500);
  await vi.advanceTimersByTimeAsync(300);
  expect(commit).not.toHaveBeenCalled();
});
it("cancels stale animation on resize/disposal and supports reduced motion", async () => {
  const { viewport, commit, motion } = fixture();
  motion.goTo(2);
  await vi.advanceTimersByTimeAsync(50);
  Object.defineProperty(viewport, "clientHeight", { value: 400 });
  motion.resize();
  await vi.advanceTimersByTimeAsync(300);
  expect(viewport.scrollTop).toBe(400);
  expect(commit).not.toHaveBeenCalled();
  motion.goTo(2);
  motion.dispose();
  await vi.advanceTimersByTimeAsync(300);
  expect(commit).not.toHaveBeenCalled();
  const reduced = new FeedMotion(viewport, 3, 1, commit, true);
  reduced.goTo(2);
  expect(viewport.scrollTop).toBe(800);
  expect(commit).toHaveBeenCalledWith(2);
});
