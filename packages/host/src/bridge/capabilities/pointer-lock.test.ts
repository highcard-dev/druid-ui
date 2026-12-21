import { afterEach, expect, it, vi } from "vitest";
import { createPointerLock } from "./pointer-lock";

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
