export interface FeedDrag {
  begin(): void;
  drag(delta: number): void;
  release(delta: number, cancelled?: boolean): void;
}

/** One scroll position moves each card's canvas and host-owned knob together. */
export class FeedMotion implements FeedDrag {
  private frame: number | undefined;
  private gesture: { scroll: number; time: number } | undefined;
  private index: number;
  constructor(
    private viewport: HTMLElement,
    private count: number,
    index: number,
    private commit: (index: number) => void,
    private reducedMotion = false,
  ) {
    this.index = this.clamp(index);
    this.resize();
  }
  private clamp(index: number) {
    return Math.max(0, Math.min(this.count - 1, index));
  }
  private stop() {
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    this.frame = undefined;
  }
  begin() {
    this.stop();
    this.gesture = { scroll: this.viewport.scrollTop, time: performance.now() };
  }
  drag(delta: number) {
    if (!this.gesture) return;
    const height = this.viewport.clientHeight;
    const low = this.clamp(this.index - 1) * height;
    const high = this.clamp(this.index + 1) * height;
    this.viewport.scrollTop = Math.max(
      low,
      Math.min(high, this.gesture.scroll - delta),
    );
  }
  release(delta: number, cancelled = false) {
    if (!this.gesture) return;
    this.drag(delta);
    const duration = Math.max(1, performance.now() - this.gesture.time);
    const distance = Math.abs(delta);
    const advance =
      !cancelled &&
      (distance >= this.viewport.clientHeight * 0.18 ||
        (distance >= 28 && distance / duration >= 0.4));
    this.gesture = undefined;
    this.goTo(this.index + (advance ? (delta < 0 ? 1 : -1) : 0));
  }
  goTo(next: number, animate = true) {
    this.stop();
    this.gesture = undefined;
    const target = this.clamp(next);
    const from = this.viewport.scrollTop;
    const to = target * this.viewport.clientHeight;
    const finish = () => {
      this.frame = undefined;
      this.viewport.scrollTop = to;
      if (target !== this.index) {
        this.index = target;
        this.commit(target);
      }
    };
    if (!animate || this.reducedMotion || Math.abs(from - to) < 0.5) {
      finish();
      return;
    }
    const started = performance.now();
    const step = () => {
      const progress = Math.min(1, (performance.now() - started) / 280);
      this.viewport.scrollTop =
        from + (to - from) * (1 - Math.pow(1 - progress, 3));
      if (progress === 1) finish();
      else this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }
  resize() {
    this.stop();
    this.gesture = undefined;
    this.viewport.scrollTop = this.index * this.viewport.clientHeight;
  }
  dispose() {
    this.stop();
    this.gesture = undefined;
  }
}
