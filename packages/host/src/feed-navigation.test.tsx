import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FeedNavigation } from "./feed-navigation";
beforeEach(() => {
  vi.stubGlobal("PointerEvent", MouseEvent);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it("passes full pointer movement to the shared card motion without its own transform", () => {
  const navigate = vi.fn();
  const drag = { begin: vi.fn(), drag: vi.fn(), release: vi.fn() };
  render(
    <FeedNavigation index={1} count={8} navigate={navigate} drag={drag} />,
  );
  const knob = screen.getByRole("button", { name: "Game navigation knob" });
  Object.defineProperties(knob, {
    setPointerCapture: { value: vi.fn() },
    releasePointerCapture: { value: vi.fn() },
  });
  expect(screen.queryByRole("slider")).toBeNull();
  fireEvent.pointerDown(knob, { clientY: 300, button: 0 });
  fireEvent.pointerMove(knob, { clientY: 200 });
  expect(navigate).not.toHaveBeenCalled();
  expect(drag.begin).toHaveBeenCalledOnce();
  expect(drag.drag).toHaveBeenCalledWith(-100);
  expect(knob.style.transform).toBe("");
  fireEvent.pointerUp(knob, { clientY: 200 });
  expect(drag.release).toHaveBeenCalledExactlyOnceWith(-100);
  expect(navigate).not.toHaveBeenCalled();
  fireEvent.pointerDown(knob, { clientY: 300, button: 0 });
  fireEvent.pointerUp(knob, { clientY: 310 });
  expect(drag.release).toHaveBeenLastCalledWith(10);
  fireEvent.pointerDown(knob, { clientY: 300, button: 0 });
  fireEvent.pointerMove(knob, { clientY: 400 });
  fireEvent.pointerCancel(knob);
  expect(drag.release).toHaveBeenLastCalledWith(100, true);
  expect(navigate).not.toHaveBeenCalled();
  expect(knob.style.transform).toBe("");
});
it("supports previous gestures and keyboard navigation while preserving shortcuts", () => {
  const navigate = vi.fn();
  const drag = { begin: vi.fn(), drag: vi.fn(), release: vi.fn() };
  render(
    <FeedNavigation index={2} count={5} navigate={navigate} drag={drag} />,
  );
  const knob = screen.getByRole("button", { name: "Game navigation knob" });
  Object.defineProperties(knob, {
    setPointerCapture: { value: vi.fn() },
    releasePointerCapture: { value: vi.fn() },
  });
  fireEvent.pointerDown(knob, { clientY: 300, button: 0 });
  fireEvent.pointerUp(knob, { clientY: 350 });
  expect(drag.release).toHaveBeenLastCalledWith(50);
  fireEvent.keyDown(knob, { key: "End" });
  expect(navigate).toHaveBeenLastCalledWith(4);
  fireEvent.keyDown(knob, { key: "ArrowUp", ctrlKey: true });
  expect(navigate).toHaveBeenCalledTimes(1);
});

it("uses a compact control row in landscape and reflows on rotation", () => {
  let change!: () => void;
  const query = {
    matches: true,
    addEventListener: vi.fn((_name, callback) => {
      change = callback;
    }),
    removeEventListener: vi.fn(),
  };
  vi.stubGlobal("matchMedia", () => query);
  render(
    <FeedNavigation
      index={1}
      count={3}
      navigate={vi.fn()}
      drag={{ begin: vi.fn(), drag: vi.fn(), release: vi.fn() }}
    />,
  );
  const nav = screen.getByRole("navigation", { name: "Game navigation" });
  expect(nav).toHaveStyle({ flexDirection: "row", width: "156px" });
  query.matches = false;
  act(() => change());
  expect(nav).toHaveStyle({ flexDirection: "column", width: "64px" });
});
