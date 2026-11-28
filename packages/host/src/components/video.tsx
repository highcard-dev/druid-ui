import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import { useContext, useLayoutEffect, useRef } from "react";
import { BrowserSurfacesContext } from "../browser/surfaces";

export const Video = defineComponent({
  name: "Video",
  description:
    "A WASM-controlled video surface, matched by instance-local id to the video WIT interface.",
  props: z.object({ id: z.string(), label: z.string().optional() }),
  component: ({ props }) => <BrowserVideo {...props} />,
});

export function BrowserVideo({ id }: { id: string; label?: string }) {
  const surfaces = useContext(BrowserSurfacesContext);
  const mount = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!surfaces) return;
    const element = surfaces.video(id);
    mount.current?.append(element);
    return () => {
      element.remove();
    };
  }, [surfaces, id]);
  return (
    <div ref={mount}>{!surfaces && "Video unavailable in this preview"}</div>
  );
}
