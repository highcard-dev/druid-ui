/** Allow a bounded number of guest animation frames before parking the live canvas worker. */
export class WorkerPresentation {
  private ticks = 0;
  private previousTick = -1;
  private held = new Set<(time: number) => void>();

  constructor(
    public speculative: boolean,
    private park: Int32Array | undefined,
    private request: (callback: (time: number) => void) => () => void,
    private parked: () => void,
    private fail: (error: unknown) => void,
  ) {}

  frame(callback: (time: number) => void) {
    const cancel = this.request((time) => {
      if (this.speculative && this.previousTick !== time) {
        if (this.ticks >= 3) {
          if (this.held.size >= 128) {
            this.fail(new Error("Standby frame queue exhausted"));
            return;
          }
          this.held.add(callback);
          return;
        }
        this.previousTick = time;
        this.ticks++;
      }
      callback(time);
    });
    return () => {
      cancel();
      this.held.delete(callback);
    };
  }

  async parkAfterFrames() {
    if (!this.park) return;
    // Let the browser present the actual OffscreenCanvas before blocking its worker.
    for (let i = 0; i < 3; i++)
      await new Promise((resolve) => this.request(resolve));
    this.parked();
    while (Atomics.load(this.park, 0) === 0) Atomics.wait(this.park, 0, 0);
    this.speculative = false;
    for (const callback of this.held) this.request(callback);
    this.held.clear();
  }
}
