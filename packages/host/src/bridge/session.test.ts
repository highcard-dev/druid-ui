import { expect, it, vi } from "vitest";
import { loadCanvasClient } from "./component";
import { startCanvasSession } from "./session";

vi.mock("./component", () => ({ loadCanvasClient: vi.fn() }));

it("preserves the trusted main-thread guest's first draw when initial resize repeats its dimensions", async () => {
  const canvas = document.createElement("canvas");
  const resize = vi.fn();
  const guest = { init: vi.fn(), resize };
  vi.mocked(loadCanvasClient).mockResolvedValue(guest);
  const metrics = {
    cssWidth: 160,
    cssHeight: 90,
    pixelRatio: 2,
    backingWidth: 320,
    backingHeight: 180,
  };
  const session = await startCanvasSession(
    canvas,
    { bytes: new Uint8Array(), mode: "canvas", files: [] },
    metrics,
    {},
    { execution: "main-thread" },
    new AbortController().signal,
    () => {},
  );
  const width = vi.spyOn(canvas, "width", "set");
  const height = vi.spyOn(canvas, "height", "set");
  try {
    await session.resize(metrics);
    expect(width).not.toHaveBeenCalled();
    expect(height).not.toHaveBeenCalled();
    await session.resize({ ...metrics, cssWidth: 150, backingWidth: 300 });
    expect(width).toHaveBeenCalledOnce();
    expect(height).not.toHaveBeenCalled();
    expect(resize).toHaveBeenCalledTimes(2);
  } finally {
    await session.dispose();
  }
});
