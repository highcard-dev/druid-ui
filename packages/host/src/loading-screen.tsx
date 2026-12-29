import { useState, type ComponentType } from "react";
import type { Library } from "@openuidev/react-lang";
import type { DruidUIHostProps } from "./druid-ui-host";

export type StartupStage =
  "download" | "wasm" | "init" | "graphics" | "configured" | "ready";
type Mode = "openui" | "canvas";
type Step = { stage: StartupStage; startedAt: number };
export interface LoadingScreenProps {
  status: "loading" | "error";
  stage: StartupStage;
  /** Monotonic performance.now() timestamps, including the current step. */
  steps: readonly Step[];
  mode?: Mode;
  execution?: "main-thread" | "worker";
  artifactBytes?: number;
  attempt: number;
  error?: {
    id: string;
    kind: "jspi" | "offscreen" | "watchdog" | "gpu" | "download" | "runtime";
    occurredAt: number;
  };
  /** A guest may wait for input before drawing its first frame. */
  continueWithoutFrame?: () => void;
  retry: () => void;
}

function classify(
  cause: unknown,
): NonNullable<LoadingScreenProps["error"]>["kind"] {
  const message =
    cause instanceof Error
      ? cause.message
      : typeof cause === "string"
        ? cause
        : "";
  if (message.startsWith("This WASM client requires WebAssembly JSPI"))
    return "jspi";
  if (message.startsWith("Worker canvas execution requires OffscreenCanvas"))
    return "offscreen";
  if (message === "Canvas worker stopped responding") return "watchdog";
  if (
    message === "WebGPU canvas unavailable" ||
    message === "WebGPU unavailable"
  )
    return "gpu";
  if (message.startsWith("WASM request failed (")) return "download";
  return "runtime";
}

type Progress = {
  stage: StartupStage | "submitted";
  mode?: Mode;
  artifactBytes?: number;
};
export type ContentProps<L extends Library<any>> = DruidUIHostProps<L> & {
  progress?: (event: Progress) => void;
};

export function ScreenHost<L extends Library<any>>({
  Content,
  Screen,
  host,
  attempt,
  retry,
}: {
  Content: ComponentType<ContentProps<L>>;
  Screen: ComponentType<LoadingScreenProps>;
  host: DruidUIHostProps<L>;
  attempt: number;
  retry: () => void;
}) {
  const [state, set] = useState<
    Pick<
      LoadingScreenProps,
      "stage" | "steps" | "artifactBytes" | "mode" | "error"
    >
  >(() => ({
    stage: "download",
    steps: [{ stage: "download", startedAt: performance.now() }],
  }));
  const [initialized, setInitialized] = useState(false);
  function fail(cause: unknown) {
    const error = {
      id: crypto.randomUUID(),
      kind: classify(cause),
      occurredAt: performance.now(),
    };
    set((previous) => (previous.error ? previous : { ...previous, error }));
    host.onRuntimeError?.(cause);
  }
  function progress({ stage: next, ...detail }: Progress) {
    if (next === "ready") setInitialized(true);
    const startedAt = performance.now();
    set((previous) => {
      if (previous.error || previous.stage === "ready") return previous;
      // Canvas init may resolve before WebGPU submits its first frame.
      if (
        next === "ready" &&
        (previous.stage === "graphics" || previous.stage === "configured")
      )
        return previous;
      const stage = next === "submitted" ? "ready" : next;
      if (stage === previous.stage) return previous;
      return {
        ...previous,
        ...detail,
        stage,
        steps: [...previous.steps, { stage, startedAt }],
      };
    });
  }
  const visible = !!state.error || state.stage !== "ready";
  return (
    <div
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        minHeight: 0,
      }}
    >
      {!state.error && (
        <Content
          {...host}
          parentHandlesLoading
          progress={progress}
          onRuntimeError={fail}
          onError={(errors) => {
            host.onError?.(errors);
            if (errors.some((item) => item.severity !== "warning"))
              fail(new Error("Invalid UI document"));
          }}
          onCanvasStatusChange={(status) => {
            if (status === "ready") progress({ stage: "ready" });
            host.onCanvasStatusChange?.(status);
          }}
        />
      )}
      {visible && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            zIndex: 1,
            overflow: "auto",
          }}
        >
          <Screen
            {...state}
            status={state.error ? "error" : "loading"}
            execution={
              state.mode === "openui"
                ? "main-thread"
                : state.mode
                  ? (host.canvasRuntime?.execution ?? "worker")
                  : undefined
            }
            continueWithoutFrame={
              initialized && !state.error
                ? () => progress({ stage: "submitted" })
                : undefined
            }
            attempt={attempt}
            retry={retry}
          />
        </div>
      )}
    </div>
  );
}
