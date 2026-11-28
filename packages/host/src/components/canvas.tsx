import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import { useContext, useLayoutEffect, useRef } from "react";
import { BrowserSurfacesContext } from "../browser/surfaces";

export const Canvas = defineComponent({
  name: "Canvas",
  description:
    "A WASM-controlled drawing surface. Width and height are backing pixels, not layout styling. Use its instance-local id with the canvas WIT interface.",
  props: z.object({
    id: z.string(),
    width: z.number().int().positive().optional(),
    height: z.number().int().positive().optional(),
    label: z.string().optional(),
  }),
  component: ({ props }) => <BrowserCanvas {...props} />,
});

export function BrowserCanvas({
  id,
  width = 640,
  height = 360,
}: {
  id: string;
  width?: number;
  height?: number;
  label?: string;
}) {
  const surfaces = useContext(BrowserSurfacesContext);
  const mount = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!surfaces) return;
    const element = surfaces.getCanvas(surfaces.canvas(id, width, height));
    mount.current?.append(element);
    return () => {
      element.remove();
    };
  }, [surfaces, id, width, height]);
  return (
    <div ref={mount}>{!surfaces && "Canvas unavailable in this preview"}</div>
  );
}
