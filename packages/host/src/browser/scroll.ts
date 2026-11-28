import { createContext } from "react";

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
