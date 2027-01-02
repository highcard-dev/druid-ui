import { afterEach, expect, it, vi } from "vitest";
import { createClipboard } from "./clipboard";

function scene() {
  const region = document.createElement("div");
  region.tabIndex = 0;
  document.body.append(region);
  region.focus();
  const controller = new AbortController();
  const paste = vi.fn();
  const active = vi.fn(() => true);
  const writeText = vi.fn(async (_text: string) => {});
  vi.stubGlobal("navigator", {
    clipboard: { writeText },
    userActivation: { isActive: true },
  });
  // jsdom cannot construct trusted events. Exercise the installed handlers.
  const listeners = vi.spyOn(region, "addEventListener");
  const api = createClipboard(region, controller.signal, active, paste);
  const send = (type: string, extra: object = {}) => {
    const listener = listeners.mock.calls.find(
      ([name]) => name === type,
    )![1] as EventListener;
    listener({
      isTrusted: true,
      target: region,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
      ...extra,
    } as unknown as Event);
  };
  return { region, controller, active, paste, api, writeText, send, listeners };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it("delivers plain text only on an explicit paste into the active field", async () => {
  const { api, paste, send, region, active, controller } = scene();
  const getData = vi.fn(() => "SFY6K\n");
  const event = { clipboardData: { getData } };
  send("paste", event);
  await api.setPasteEnabled(true);
  send("paste", { ...event, isTrusted: false });
  send("paste", { ...event, target: document.createElement("input") });
  active.mockReturnValue(false);
  send("paste", event);
  active.mockReturnValue(true);
  expect(getData).not.toHaveBeenCalled();
  send("paste", event);
  expect(getData).toHaveBeenCalledWith("text/plain");
  expect(paste).toHaveBeenCalledWith("SFY6K\n");
  await api.setPasteEnabled(false);
  send("paste", event);
  await api.setPasteEnabled(true);
  region.blur();
  await expect(api.setPasteEnabled(true)).rejects.toThrow(/Focus/);
  region.focus();
  send("paste", event);
  await api.setPasteEnabled(true);
  controller.abort();
  send("paste", event);
  expect(paste).toHaveBeenCalledTimes(1);
});

it("requires a fresh gesture for each copy and propagates browser denial", async () => {
  const { api, send, writeText } = scene();
  await expect(api.writeText("a")).rejects.toThrow(/gesture/);
  send("keydown", { isTrusted: false });
  await expect(api.writeText("a")).rejects.toThrow(/gesture/);
  send("pointerdown");
  await api.writeText("SFY6K");
  expect(writeText).toHaveBeenCalledWith("SFY6K");
  await expect(api.writeText("b")).rejects.toThrow(/gesture/);
  send("keydown");
  writeText.mockRejectedValueOnce(new Error("denied"));
  await expect(api.writeText("c")).rejects.toThrow("denied");
});

it("rejects oversized clipboard payloads in both directions", async () => {
  const { api, send, paste, writeText } = scene();
  const huge = "A".repeat(65537);
  await api.setPasteEnabled(true);
  send("paste", { clipboardData: { getData: () => huge } });
  expect(paste).not.toHaveBeenCalled();
  send("pointerup");
  await expect(api.writeText(huge)).rejects.toThrow(/too long/);
  expect(writeText).not.toHaveBeenCalled();
});

it("observes copy gestures before BrowserPointer stops propagation", () => {
  const { listeners } = scene();
  for (const event of ["pointerdown", "pointerup"]) {
    expect(listeners).toHaveBeenCalledWith(
      event,
      expect.any(Function),
      expect.objectContaining({ capture: true }),
    );
  }
});
