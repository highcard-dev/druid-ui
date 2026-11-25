import { createContext, useContext, useLayoutEffect, useRef } from "react";
import { Surfaces } from "../bridge/browser/surfaces";
export { Surfaces } from "../bridge/browser/surfaces";

export const BrowserSurfacesContext = createContext<Surfaces | null>(null);

/** Register these in any OpenUI library. No Druid platform providers are needed. */
export function BrowserCanvas({
  id,
  width = 640,
  height = 360,
  label = "Canvas",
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
    element.setAttribute("aria-label", label);
    mount.current?.append(element);
    return () => {
      element.remove();
    };
  }, [surfaces, id, width, height, label]);
  return (
    <div ref={mount} role="group" aria-label={label}>
      {!surfaces && "Canvas unavailable in this preview"}
    </div>
  );
}

export function BrowserVideo({
  id,
  label = "Video",
}: {
  id: string;
  label?: string;
}) {
  const surfaces = useContext(BrowserSurfacesContext);
  const mount = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!surfaces) return;
    const element = surfaces.video(id);
    element.setAttribute("aria-label", label);
    mount.current?.append(element);
    return () => {
      element.remove();
    };
  }, [surfaces, id, label]);
  return (
    <div ref={mount} role="group" aria-label={label}>
      {!surfaces && "Video unavailable in this preview"}
    </div>
  );
}
