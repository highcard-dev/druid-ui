import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { CanvasRuntimeOptions, CanvasStatus } from "./bridge/session";

import { observeViewport } from "./browser/viewport";
import { usePageVisible } from "./hooks/use-page-visible";
import type { ViewportMetrics } from "@druid-ui/client/types";

export type ChildActivity = "active" | "standby" | "inactive";
type Instance = {
  key: number;
  options: Partial<CanvasRuntimeOptions>;
  selected: boolean;
  activate?: () => void;
  failed?: boolean;
  promoted?: boolean;
};
const standbySlots = new WeakMap<object, Set<Instance>>();

export function EmbeddedCanvas({
  activity,
  owner,
  status,
  render,
}: {
  activity: ChildActivity;
  owner: object;
  status: (state: CanvasStatus | "standby-ready") => void;
  render: (
    key: number,
    options: Partial<CanvasRuntimeOptions>,
    report: (s: CanvasStatus) => void,
  ) => ReactNode;
}) {
  const mount = useRef<HTMLDivElement>(null);
  const report = useRef(status);
  report.current = status;
  const current = useRef<Instance | null>(null);
  const serial = useRef(0);
  const [instance, setInstance] = useState<Instance | null>(null);
  const [size, setSize] = useState<ViewportMetrics | null>(null);
  const visible = usePageVisible();
  useLayoutEffect(() => {
    const stop = observeViewport(mount.current!, setSize);
    return () => {
      stop();
      current.current = null;
    };
  }, []);
  const standbySize = activity === "standby" ? size : null;
  useLayoutEffect(() => {
    const previous = current.current;
    if (
      activity === "active" &&
      previous &&
      !previous.failed &&
      (visible || previous.selected)
    ) {
      previous.selected = true;
      if (previous.options.active === false) {
        delete previous.options.active;
        // Start the already prepared artifact on hosts without shared memory.
        setInstance({ ...previous });
      } else if (previous.activate) {
        previous.promoted = true;
        previous.activate();
        previous.activate = undefined;
        report.current("ready");
      }
      return;
    }
    if (
      !visible ||
      activity === "inactive" ||
      (activity === "standby" && !standbySize)
    ) {
      current.current = null;
      setInstance(null);
      report.current("inactive");
      return;
    }
    const next: Instance = {
      key: ++serial.current,
      selected: activity === "active",
      options: { execution: "worker" },
    };
    current.current = next;
    let slots = standbySlots.get(owner);
    if (activity === "standby") {
      if (!slots) {
        slots = new Set();
        standbySlots.set(owner, slots);
      }
      if (
        globalThis.crossOriginIsolated &&
        typeof SharedArrayBuffer !== "undefined" &&
        slots.size < 2
      ) {
        slots.add(next);
        next.options.standby = {
          parked(activate) {
            if (current.current !== next) return;
            if (next.selected) {
              next.promoted = true;
              activate();
              report.current("ready");
            } else {
              next.activate = activate;
              report.current("standby-ready");
            }
          },
        };
      } else {
        next.options.active = false;
      }
    }
    setInstance(next);
    report.current("loading");
    return () => {
      slots?.delete(next);
    };
  }, [activity, owner, standbySize, visible]);

  const reportInstance = (state: CanvasStatus) => {
    const live = current.current;
    if (!live || live.key !== instance?.key) return;
    if (state === "ready" && live.options.standby && !live.promoted) return;
    if (state === "error" && live.options.standby && !live.promoted) {
      live.failed = true;
      if (!live.selected) {
        setInstance(null);
        return;
      }
      // A guest may need media or another active-only capability during init.
      const retry: Instance = {
        key: ++serial.current,
        selected: true,
        options: { execution: "worker" },
      };
      current.current = retry;
      setInstance(retry);
      return;
    }
    report.current(state);
  };
  return (
    <div ref={mount} style={{ width: "100%", height: "100%" }}>
      {instance && render(instance.key, instance.options, reportInstance)}
    </div>
  );
}
