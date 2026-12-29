import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EmbeddedCanvas, type ChildActivity } from "./embedded-canvas";
import type { CanvasRuntimeOptions, CanvasStatus } from "./bridge/session";

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 240, 160),
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function mount(iso: boolean) {
  vi.stubGlobal("crossOriginIsolated", iso);
  const owner = {},
    status = vi.fn();
  let options: Partial<CanvasRuntimeOptions> = {};
  let report: (state: CanvasStatus) => void;
  const child = (activity: ChildActivity) => (
    <EmbeddedCanvas
      owner={owner}
      activity={activity}
      status={status}
      render={(key, opts, callback) => {
        options = opts;
        report = callback;
        return <canvas key={key} data-live />;
      }}
    />
  );
  const view = render(child("standby"));
  return {
    status,
    options: () => options,
    live: () => view.container.querySelector("canvas"),
    select: () => view.rerender(child("active")),
    fail: () => act(() => report("error")),
  };
}
it.each([true, false])(
  "promotes the original canvas when selection precedes parking: %s",
  (early) => {
    const game = mount(true),
      first = game.live(),
      activate = vi.fn();
    if (early) game.select();
    act(() => game.options().standby!.parked(activate));
    if (!early) {
      expect(game.status).toHaveBeenLastCalledWith("standby-ready");
      game.select();
    }
    expect(game.status).toHaveBeenLastCalledWith("ready");
    expect(activate).toHaveBeenCalledOnce();
    expect(game.live()).toBe(first);
  },
);
it("prepares without running on a nonisolated host until selection", () => {
  const game = mount(false);
  expect(game.options().active).toBe(false);
  expect(game.options().standby).toBeUndefined();
  game.select();
  expect(game.options().active).toBeUndefined();
});
it("retries failed standby initialization with active capabilities on selection", () => {
  const game = mount(true);
  game.fail();
  expect(game.live()).toBeNull();
  game.select();
  expect(game.live()).toBeTruthy();
  expect(game.options().standby).toBeUndefined();
});

it("keeps the active child selected when the page is hidden", () => {
  const game = mount(false);
  game.select();
  const first = game.live();
  expect(first).toBeTruthy();
  for (const hidden of [true, false]) {
    vi.spyOn(document, "hidden", "get").mockReturnValue(hidden);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(game.live()).toBe(first);
  }
});
