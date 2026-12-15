import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import type { ReactNode } from "react";

export const Viewport = defineComponent({
  name: "Viewport",
  description:
    "A drawing surface with in-viewport UI. Surface determines its dimensions; compose Overlay children for accessible game HUDs and menus. No clipping or positioning outside this viewport.",
  props: z.object({
    surface: z.unknown(),
    children: z.array(z.unknown()),
    fill: z.boolean().optional(),
  }),
  component: ({ props, renderNode }) => (
    <BrowserViewport fill={props.fill} surface={renderNode(props.surface)}>
      {renderNode(props.children)}
    </BrowserViewport>
  ),
});

/** A surface and ordinary accessible controls sharing the same bounds. */
function BrowserViewport({
  fill = true,
  surface,
  children,
}: {
  fill?: boolean;
  surface: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      data-druid-viewport
      style={{
        position: "relative",
        isolation: "isolate",
        width: fill ? "100%" : "fit-content",
        height: fill ? "100%" : undefined,
        maxWidth: "100%",
        overflow: "hidden",
      }}
    >
      {surface}
      {children}
    </div>
  );
}
