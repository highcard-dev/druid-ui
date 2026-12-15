import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import { useContext, useRef } from "react";
import { DruidUIHost } from "../druid-ui-host";
import { RuntimeEnvironmentContext, fetchCanvas } from "../runtime-environment";
import { dimensions } from "../bridge/browser/resources";

import { EmbeddedCanvas, type ChildActivity } from "../embedded-canvas";
import type { CanvasRuntimeOptions, CanvasStatus } from "../bridge/session";

export const CanvasApp = defineComponent({
  name: "CanvasApp",
  description:
    "An independently hosted canvas-only WASM application. Fills its parent by default. Supply width and height for an inline surface. Relative URLs resolve against the parent WASM. Each app has its own state and resources; overlays do not send commands to it.",
  props: z.object({
    id: z.string(),
    wasmUrl: z.string(),
    width: z.number().int().positive().optional(),
    height: z.number().int().positive().optional(),
    label: z.string().optional(),
    fill: z.boolean().optional(),
    activity: z.enum(["inactive", "standby", "active"]).optional(),
    statusAction: z.string().optional(),
  }),
  component: ({ props }) => <BrowserCanvasApp {...props} />,
});

export interface BrowserCanvasAppProps {
  id: string;
  wasmUrl: string;
  width?: number;
  height?: number;
  label?: string;
  fill?: boolean;
  activity?: ChildActivity;
  statusAction?: string;
}
export function BrowserCanvasApp({
  id,
  wasmUrl,
  width,
  height,
  fill = width === undefined && height === undefined,
  activity,
  statusAction,
}: BrowserCanvasAppProps) {
  const group = useRef({});
  const environment = useContext(RuntimeEnvironmentContext);

  width ??= 640;
  height ??= 360;
  dimensions(width, height);
  let url: string | undefined;
  let error: string | undefined;
  try {
    const base = new URL(
      environment?.sourceUrl ?? document.baseURI,
      document.baseURI,
    );
    const resolved = new URL(wasmUrl, base);
    if (!["http:", "https:"].includes(resolved.protocol))
      throw new Error("CanvasApp requires an HTTP(S) WASM URL");
    url = resolved.href;
  } catch (cause) {
    error = String(cause);
  }
  if (!environment) return <span>Canvas app unavailable in this preview</span>;
  if (!url) return <p data-druid-error>Invalid canvas app URL: {error}</p>;
  const render = (
    key: number,
    options: Partial<CanvasRuntimeOptions>,
    report?: (s: CanvasStatus) => void,
  ) => (
    <DruidUIHost
      key={JSON.stringify([id, url, key])}
      onCanvasStatusChange={report}
      canvasOnly
      wasmUrl={url}
      fetchResource={environment.fetchCanvasResource ?? fetchCanvas}
      toolProvider={environment.toolProvider}
      additionalImports={environment.additionalImports}
      confirmHttpRequest={environment.confirmHttpRequest}
      parentHandlesLoading={!!activity}
      canvasRuntime={{
        ...environment.canvasRuntime,
        controls:
          activity === "active"
            ? environment.canvasRuntime?.controls
            : undefined,
        ...options,
        group: activity ? group.current : environment.canvasRuntime?.group,
        storageId:
          environment.canvasRuntime?.childStorageId?.(id, url) ??
          (environment.canvasRuntime?.storageId
            ? JSON.stringify([
                environment.canvasRuntime.storageId,
                id,
                new URL(url).origin,
                new URL(url).pathname,
              ])
            : undefined),
      }}
    />
  );
  return (
    <div
      data-druid-canvas-app={id}
      data-activity={activity}
      inert={!!activity && activity !== "active"}
      style={
        fill
          ? { width: "100%", height: "100%", position: "relative" }
          : {
              width,
              maxWidth: "100%",
              aspectRatio: `${width} / ${height}`,
              position: "relative",
            }
      }
    >
      {activity ? (
        <EmbeddedCanvas
          key={JSON.stringify([id, url])}
          owner={environment.signal ?? environment}
          activity={activity}
          render={render}
          status={(status) => {
            if (statusAction)
              environment.dispatch?.(statusAction, { id, status });
          }}
        />
      ) : (
        render(0, {})
      )}
    </div>
  );
}
