const maxLength = 64 * 1024;

/** Only the canvas keyboard region owns paste. Native inputs keep browser behavior. */
export function createClipboard(
  region: HTMLElement | null,
  signal: AbortSignal,
  active: () => boolean,
  paste: (text: string) => void,
): typeof import("druid:openui/clipboard") {
  let enabled = false;
  let copyUntil = -1;
  const focused = () =>
    !!region &&
    !signal.aborted &&
    active() &&
    !document.hidden &&
    document.hasFocus() &&
    document.activeElement === region;

  const gesture = (event: Event) => {
    if (event.isTrusted && focused()) copyUntil = performance.now() + 1000;
  };
  // BrowserPointer stops bubbling before the enclosing keyboard region.
  region?.addEventListener("pointerdown", gesture, { signal, capture: true });
  region?.addEventListener("pointerup", gesture, { signal, capture: true });
  region?.addEventListener("keydown", gesture, { signal });
  region?.addEventListener(
    "blur",
    () => {
      enabled = false;
      copyUntil = -1;
    },
    { signal },
  );
  region?.addEventListener(
    "paste",
    (event) => {
      if (
        !enabled ||
        !focused() ||
        !event.isTrusted ||
        event.defaultPrevented ||
        event.target !== region
      )
        return;
      const text = event.clipboardData?.getData("text/plain");
      if (!text || text.length > maxLength) return;
      event.preventDefault();
      event.stopPropagation();
      paste(text);
    },
    { signal },
  );

  return {
    async setPasteEnabled(value) {
      if (value && !focused())
        throw new Error("Focus the canvas before enabling paste");
      enabled = value;
    },
    async writeText(text) {
      if (
        !focused() ||
        performance.now() > copyUntil ||
        !navigator.userActivation?.isActive
      )
        throw new Error("Copy requires a user gesture in the focused canvas");
      copyUntil = -1;
      if (text.length > maxLength) throw new Error("Clipboard text too long");
      if (!navigator.clipboard?.writeText)
        throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(text);
    },
  };
}
