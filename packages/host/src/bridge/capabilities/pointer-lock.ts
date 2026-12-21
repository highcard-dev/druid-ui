import type { PointerLockStatus } from "@druid-ui/client/types";

const roots = "[data-druid-openui-root], [data-druid-canvas-root]";

// Some browsers return void. In both API variants the document owns the lock.
function transition(target: HTMLElement, enter: boolean): Promise<void> {
  const doc = target.ownerDocument;
  if ((doc.pointerLockElement === target) === enter) return Promise.resolve();
  if (enter && doc.pointerLockElement)
    return Promise.reject(new Error("Pointer already locked"));
  return new Promise((resolve, reject) => {
    const listeners = new AbortController();
    const finish = (error?: unknown) => {
      listeners.abort();
      clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    };
    const denied = () =>
      finish(new Error("Pointer lock unavailable or denied"));
    const timer = setTimeout(denied, 3000);
    const options = { signal: listeners.signal };
    doc.addEventListener("pointerlockerror", denied, options);
    doc.addEventListener(
      "pointerlockchange",
      () => {
        if ((doc.pointerLockElement === target) === enter) finish();
        else denied();
      },
      options,
    );
    try {
      const result = enter
        ? target.requestPointerLock()
        : doc.exitPointerLock();
      result?.catch(finish);
    } catch (error) {
      finish(error);
    }
  });
}

export function lockPointer(target: HTMLElement) {
  return transition(target, true);
}

export function createPointerLock(
  root: () => HTMLElement | null,
  signal: AbortSignal,
) {
  const owns = (element: Element | null): element is HTMLElement =>
    !!element?.hasAttribute("data-druid-pointer") &&
    !!root() &&
    element.closest(roots) === root();
  function state(): PointerLockStatus {
    const target = document.pointerLockElement;
    const active = owns(target);
    return {
      supported: !!root()?.requestPointerLock,
      active,
      region: active ? target.dataset.druidPointer : undefined,
    };
  }
  async function request(region: string) {
    const targets = Array.from(
      root()?.querySelectorAll<HTMLElement>("[data-druid-pointer]") ?? [],
    ).filter((el) => owns(el) && el.dataset.druidPointer === region);
    const target = targets[0];
    if (
      !target ||
      targets.length !== 1 ||
      !target.hasAttribute("data-pointer-enabled") ||
      target.closest("[inert]") ||
      document.activeElement?.closest(roots) !== root() ||
      document.hidden
    )
      throw new Error("Pointer region unavailable");
    await lockPointer(target);
    if (
      signal.aborted ||
      !owns(target) ||
      !target.hasAttribute("data-pointer-enabled")
    ) {
      await transition(target, false);
      throw new Error("Pointer region disposed");
    }
  }
  async function exit() {
    const target = document.pointerLockElement;
    if (owns(target)) await transition(target, false);
  }
  signal.addEventListener("abort", () => void exit().catch(() => {}), {
    once: true,
  });
  return { state, request, exit };
}
