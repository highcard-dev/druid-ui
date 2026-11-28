import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import type { ReactNode } from "react";

export const Overlay = defineComponent({
  name: "Overlay",
  description:
    "Controls inside a Viewport, anchored top, bottom or center. Center panels are width-bounded and scroll within the viewport. Set interactive=false for a click-through HUD. End alignment fits the panel to its content and leaves the rest of the surface available for input.",
  props: z.object({
    position: z.enum(["top", "bottom", "center"]),
    children: z.array(z.unknown()),
    interactive: z.boolean().optional(),
    align: z.literal("end").optional(),
  }),
  component: ({ props, renderNode }) => (
    <BrowserOverlay {...props}>{renderNode(props.children)}</BrowserOverlay>
  ),
});

function BrowserOverlay({
  position,
  children,
  interactive = true,
  align,
}: {
  position: "top" | "bottom" | "center";
  children: ReactNode;
  interactive?: boolean;
  align?: "end";
}) {
  const padding = "clamp(0.25rem, 1.5%, 0.75rem)";
  return (
    <div
      data-druid-overlay={position}
      style={{
        position: "absolute",
        inset: 0,
        padding,
        ...(align === "end" && {
          paddingRight: `max(${padding}, env(safe-area-inset-right))`,
          paddingLeft: `max(${padding}, env(safe-area-inset-left))`,
          paddingTop: `max(${padding}, env(safe-area-inset-top))`,
          paddingBottom: `max(${padding}, env(safe-area-inset-bottom))`,
        }),
        display: "flex",
        flexDirection: "column",
        pointerEvents: "none",
        justifyContent:
          position === "top"
            ? "flex-start"
            : position === "bottom"
              ? "flex-end"
              : "center",
        alignItems: align === "end" ? "flex-end" : position === "center" ? "center" : "stretch",
      }}
    >
      <div
        style={{
          pointerEvents: interactive ? "auto" : "none",
          maxHeight: "100%",
          overflow: "auto",
          minWidth: 0,
          width: align === "end" ? "fit-content" : "100%",
          maxWidth: position === "center" ? "28rem" : align === "end" ? "100%" : undefined,
        }}
      >
        {children}
      </div>
    </div>
  );
}
