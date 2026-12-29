import { afterEach, expect, it, vi } from "vitest";
import { createPointerLock, lockPointer } from "./pointer-lock";

function scene() {
  const controller = new AbortController();
  const root = document.createElement("section");
  root.dataset.druidOpenuiRoot = "";
  root.innerHTML =
    '<div tabindex="0" data-druid-pointer="aim" data-pointer-enabled></div>';
  document.body.append(root);
  const target = root.firstElementChild as HTMLElement;
  const change = (value: HTMLElement | null) => {
    Object.defineProperty(document, "pointerLockElement", {
      configurable: true,
      value,
    });
    document.dispatchEvent(new Event("pointerlockchange"));
  };
  target.requestPointerLock = vi.fn(async () => change(target));
  document.exitPointerLock = vi.fn(() => change(null));
  return {
    root,
    target,
    controller,
    api: createPointerLock(() => root, controller.signal),
  };
}
afterEach(() => {
  document.body.replaceChildren();
  Reflect.deleteProperty(document, "pointerLockElement");
  Reflect.deleteProperty(document, "exitPointerLock");
});

it("isolates nested guest regions and releases on disposal", async () => {
  const outer = scene(),
    inner = scene();
  outer.root.append(inner.root);
  inner.target.focus();
  await expect(outer.api.request("aim")).rejects.toThrow();
  await inner.api.request("aim");
  expect(inner.api.state()).toMatchObject({ active: true, region: "aim" });
  expect(outer.api.state().active).toBe(false);
  await outer.api.exit();
  expect(document.exitPointerLock).not.toHaveBeenCalled();
  inner.controller.abort();
  expect(document.exitPointerLock).toHaveBeenCalledOnce();
  expect(inner.api.state().active).toBe(false);
});

it("rejects unknown and ambiguous regions and propagates browser denial", async () => {
  const { root, target, api } = scene();
  target.focus();
  await expect(api.request("missing")).rejects.toThrow();
  root.append(target.cloneNode());
  await expect(api.request("aim")).rejects.toThrow();
  expect(target.requestPointerLock).not.toHaveBeenCalled();
  root.lastChild!.remove();
  target.requestPointerLock = async () => {
    throw new Error("Denied");
  };
  await expect(api.request("aim")).rejects.toThrow("Denied");
  expect(api.state().active).toBe(false);
});

it("prefers raw motion on direct click capture and does not relock on Escape", async () => {
  const { target, api } = scene();
  await lockPointer(target);
  expect(target.requestPointerLock).toHaveBeenCalledWith({
    unadjustedMovement: true,
  });
  document.exitPointerLock();
  expect(api.state().active).toBe(false);
  expect(target.requestPointerLock).toHaveBeenCalledOnce();
});

it.each(["throw", "reject"])(
  "falls back once on unsupported raw motion (%s)",
  async (mode) => {
    const { target, api } = scene();
    target.focus();
    const unsupported = new DOMException("Unsupported", "NotSupportedError");
    const original = target.requestPointerLock;
    target.requestPointerLock = vi
      .fn()
      .mockImplementationOnce(() => {
        if (mode === "throw") throw unsupported;
        return Promise.reject(unsupported);
      })
      .mockImplementationOnce(async () => {
        await Promise.resolve();
        document.dispatchEvent(new Event("pointerlockerror"));
        await original();
      });
    await api.request("aim");
    expect(vi.mocked(target.requestPointerLock).mock.calls).toEqual([
      [{ unadjustedMovement: true }],
      [],
    ]);
    expect(api.state().active).toBe(true);
  },
);

it.each(["NotAllowedError", "SecurityError", "AbortError"])(
  "does not retry after %s",
  async (name) => {
    const { target } = scene();
    const error = new DOMException("Denied", name);
    target.requestPointerLock = vi.fn().mockRejectedValue(error);
    await expect(lockPointer(target)).rejects.toBe(error);
    expect(target.requestPointerLock).toHaveBeenCalledOnce();
  },
);

it("respects event-only browser denial", async () => {
  const { target } = scene();
  target.requestPointerLock = vi.fn().mockImplementation(() => {
    queueMicrotask(() => document.dispatchEvent(new Event("pointerlockerror")));
  });
  await expect(lockPointer(target)).rejects.toThrow("denied");
  expect(target.requestPointerLock).toHaveBeenCalledOnce();
});

it("does not retry an unsupported request after the guest is disposed", async () => {
  const { target, api, controller } = scene();
  target.focus();
  target.requestPointerLock = vi
    .fn()
    .mockRejectedValue(new DOMException("Unsupported", "NotSupportedError"));
  const request = api.request("aim");
  controller.abort();
  await expect(request).rejects.toThrow("Unsupported");
  expect(target.requestPointerLock).toHaveBeenCalledOnce();
});
