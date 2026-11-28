export interface AnimationClock {
  now(): number;
  nextFrame(): Promise<number>;
  pause(): void;
}

/** Pause presentation without aborting the storage work needed to checkpoint. */
export function createAnimation(
  signal: AbortSignal,
  request: (callback: (time: number) => void) => () => void = (callback) => {
    const id = requestAnimationFrame(callback);
    return () => cancelAnimationFrame(id);
  },
): AnimationClock {
  let active = true;
  const pending = new Set<() => void>();
  return {
    now: () => performance.now(),
    pause() {
      active = false;
      for (const cancel of pending) cancel();
    },
    nextFrame() {
      if (signal.aborted) return Promise.reject(signal.reason);
      return new Promise<number>((resolve, reject) => {
        let cancel = () => {};
        const abort = () => {
          cancel();
          pending.delete(cancel);
          reject(signal.reason);
        };
        signal.addEventListener("abort", abort, { once: true });
        // Inactive waits stay suspended until disposal, without busy waiting.
        if (!active) return;
        cancel = request((time) => {
          if (!active || signal.aborted) return;
          pending.delete(cancel);
          signal.removeEventListener("abort", abort);
          resolve(time);
        });
        pending.add(cancel);
      });
    },
  };
}
