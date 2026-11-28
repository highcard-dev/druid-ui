import { useMemo, useEffect, useState, type RefObject } from "react";
import { createFullscreen } from "../bridge/capabilities/fullscreen";

/** Bind buttons directly to request/exit so browser user activation is retained. */
export function useFullscreen(target: RefObject<HTMLElement | null>) {
  const [status, setStatus] = useState({ supported: false, active: false });
  const [error, setError] = useState<string>();
  const fullscreen = useMemo(
    () => createFullscreen(() => target.current),
    [target],
  );
  useEffect(() => {
    const update = () => setStatus(fullscreen.state());
    update();
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, [fullscreen]);
  async function invoke(method: "request" | "exit") {
    setError(undefined);
    try {
      await fullscreen[method]();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }
  return {
    ...status,
    error,
    request: () => invoke("request"),
    exit: () => invoke("exit"),
  };
}
