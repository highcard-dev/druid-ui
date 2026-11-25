import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CanvasFeed } from "./canvas-feed";
vi.mock("./druid-ui-host", () => ({
  DruidUIHost: ({ wasmUrl }: { wasmUrl: string }) => (
    <canvas data-testid="guest" data-artifact={wasmUrl} />
  ),
}));
vi.mock("./bridge/preparation-cache", () => ({
  CanvasPreparationCache: class {
    async load() {
      return { mode: "canvas", bytes: new Uint8Array(), files: [] };
    }
    dispose() {}
    invalidate() {}
  },
}));
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("PointerEvent", MouseEvent);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it("keeps canvas and its own knob in the same moving card until the snap finishes", async () => {
  const changed = vi.fn();
  render(
    <CanvasFeed
      items={[
        { id: "a", title: "First", wasmUrl: "a.wasm" },
        { id: "b", title: "Second", wasmUrl: "b.wasm" },
      ]}
      onIndexChange={changed}
    />,
  );
  await act(async () => {});
  const canvas = screen.getByTestId("guest");
  const knob = screen.getByRole("button", { name: "Game navigation knob" });
  const card = canvas.closest("[data-feed-index]");
  expect(knob.closest("[data-feed-index]")).toBe(card);
  expect(
    document.querySelectorAll('[aria-label="Game navigation knob"]'),
  ).toHaveLength(2);
  Object.defineProperties(knob, {
    setPointerCapture: { value: vi.fn() },
    releasePointerCapture: { value: vi.fn() },
  });
  const viewport = document.querySelector<HTMLElement>("[data-feed-viewport]")!;
  fireEvent.pointerDown(knob, { clientY: 600, button: 0 });
  fireEvent.pointerMove(knob, { clientY: 400 });
  expect(viewport.scrollTop).toBe(200);
  expect(knob.style.transform).toBe("");
  expect(screen.getByTestId("guest")).toBe(canvas);
  expect(changed).not.toHaveBeenCalled();
  fireEvent.pointerCancel(knob);
  await act(async () => vi.advanceTimersByTimeAsync(300));
  expect(viewport.scrollTop).toBe(0);
  expect(screen.getByTestId("guest")).toBe(canvas);
  fireEvent.pointerDown(knob, { clientY: 600, button: 0 });
  fireEvent.pointerMove(knob, { clientY: 300 });
  fireEvent.pointerUp(knob, { clientY: 300 });
  await act(async () => vi.advanceTimersByTimeAsync(140));
  expect(screen.getByTestId("guest")).toBe(canvas);
  expect(changed).not.toHaveBeenCalled();
  await act(async () => vi.advanceTimersByTimeAsync(160));
  expect(viewport.scrollTop).toBe(800);
  expect(screen.getByTestId("guest")).not.toBe(canvas);
  expect(changed).toHaveBeenCalledExactlyOnceWith(1);
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: "Game navigation knob" }),
  );
  expect(
    screen
      .getByRole("button", { name: "Game navigation knob" })
      .closest("[data-feed-index]"),
  ).toBe(screen.getByTestId("guest").closest("[data-feed-index]"));
});
