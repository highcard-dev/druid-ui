import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import { useContext, useLayoutEffect, useRef, type ReactNode } from "react";
import { ScrollContext } from "../browser/scroll";

export const ScrollView = defineComponent({
  name: "ScrollView",
  description:
    "An instance-local scroll container. Paged children fill the viewport.",
  props: z.object({
    id: z.string(),
    axis: z.enum(["horizontal", "vertical"]),
    children: z.array(z.unknown()),
    paged: z.boolean().optional(),
  }),
  component: ({ props, renderNode }) => (
    <BrowserScrollView {...props}>
      {props.children.map((child) => renderNode(child))}
    </BrowserScrollView>
  ),
});

function BrowserScrollView({
  id,
  axis,
  paged,
  children,
}: {
  id: string;
  axis: "horizontal" | "vertical";
  paged?: boolean;
  children: ReactNode[];
}) {
  const views = useContext(ScrollContext),
    ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => views?.register(id, ref.current!), [views, id]);
  useLayoutEffect(() => {
    if (!paged || !ref.current) return;
    const node = ref.current;
    const horizontal = axis === "horizontal";
    const extent = () => (horizontal ? node.clientWidth : node.clientHeight);
    let length = extent(),
      fraction = 0;
    const remember = () => {
      if (length && extent() === length)
        fraction = (horizontal ? node.scrollLeft : node.scrollTop) / length;
    };
    const observer = new ResizeObserver(() => {
      const next = extent();
      if (next > 0 && next !== length) {
        length = next;
        if (horizontal) node.scrollLeft = Math.round(fraction) * next;
        else node.scrollTop = Math.round(fraction) * next;
      }
    });
    node.addEventListener("scroll", remember);
    observer.observe(node);
    return () => {
      node.removeEventListener("scroll", remember);
      observer.disconnect();
    };
  }, [axis, paged]);
  return (
    <div
      data-druid-scroll={id}
      ref={ref}
      style={{
        display: "flex",
        flexDirection: axis === "vertical" ? "column" : "row",
        width: "100%",
        height: "100%",
        overflow: paged ? "hidden" : "auto",
        overscrollBehavior: "contain",
      }}
    >
      {children.map((child, i) => (
        <div
          key={i}
          style={{
            flex: paged ? "0 0 100%" : "0 0 auto",
            minHeight: 0,
            minWidth: 0,
          }}
        >
          {child}
        </div>
      ))}
    </div>
  );
}
