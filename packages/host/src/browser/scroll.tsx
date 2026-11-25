import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from "react";

export class ScrollViews {
  private views = new Map<string, HTMLDivElement>();
  register(id: string, node: HTMLDivElement) {
    if (this.views.has(id)) throw new Error(`Duplicate ScrollView: ${id}`);
    this.views.set(id, node);
    return () => {
      this.views.delete(id);
    };
  }
  get(id: string) {
    const node = this.views.get(id);
    if (!node) throw new Error(`Unknown ScrollView: ${id}`);
    return node;
  }
  metrics = (id: string) => {
    const node = this.get(id);
    return {
      width: node.clientWidth,
      height: node.clientHeight,
      contentWidth: node.scrollWidth,
      contentHeight: node.scrollHeight,
      x: node.scrollLeft,
      y: node.scrollTop,
      reducedMotion:
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ??
        false,
    };
  };
  scrollTo = (id: string, x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y))
      throw new Error("Invalid scroll position");
    const node = this.get(id);
    node.scrollLeft = x;
    node.scrollTop = y;
    return this.metrics(id);
  };
}
export const ScrollContext = createContext<ScrollViews | null>(null);
export function BrowserScrollView({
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
