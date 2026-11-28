/** Main-thread media stays silent whenever the owning guest loses audio focus. */
export class MediaFocus {
  private contexts = new Map<AudioContext, GainNode>();
  private videos = new Map<HTMLVideoElement, boolean>();
  constructor(private muted: boolean) {}
  output(context: AudioContext) {
    let gain = this.contexts.get(context);
    if (!gain) {
      gain = context.createGain();
      gain.gain.value = this.muted ? 0 : 1;
      gain.connect(context.destination);
      this.contexts.set(context, gain);
    }
    return gain;
  }
  video(element: HTMLVideoElement, muted: boolean) {
    this.videos.set(element, muted);
    element.muted = muted || this.muted;
  }
  closeContext(context: AudioContext) {
    this.contexts.get(context)?.disconnect();
    this.contexts.delete(context);
  }
  closeVideo(element: HTMLVideoElement) {
    this.videos.delete(element);
  }
  setMuted(muted: boolean) {
    this.muted = muted;
    for (const gain of this.contexts.values()) gain.gain.value = muted ? 0 : 1;
    for (const [element, ownMuted] of this.videos)
      element.muted = ownMuted || muted;
  }
  /** Invoke directly from a trusted sound control. */
  unlock() {
    return Promise.all(
      [...this.contexts.keys()]
        .filter((context) => context.state === "suspended")
        .map((context) => context.resume()),
    );
  }
  dispose() {
    this.setMuted(true);
    for (const gain of this.contexts.values()) gain.disconnect();
    this.contexts.clear();
    this.videos.clear();
  }
}
