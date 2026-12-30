import type { Resources } from "./resources";
import type {
  MediaStreamConstraints as Constraints,
  MediaTrackConstraints,
} from "druid:openui/media-devices";
import type { TrackEvent, TrackKind } from "druid:openui/media-stream";
import {
  Lease,
  expose,
  localOps,
  type Operations,
  type ResourceImports,
} from "./resource-api";

// One message per 1024 frames. The worklet produces silence, never microphone feedback.
const processor = `
class Recorder extends AudioWorkletProcessor {
  data = new Float32Array(1024);
  cursor = 0;
  process(inputs) {
    for (const sample of inputs[0]?.[0] ?? []) {
      this.data[this.cursor++] = sample;
      if (this.cursor === this.data.length) {
        this.port.postMessage(this.data);
        this.cursor = 0;
      }
    }
    return true;
  }
}
registerProcessor("druid-capture", Recorder);`;

function source(track: MediaStreamTrack) {
  const changes = new Set<(e: TrackEvent) => void>();
  let owners = 0;
  const notify = (type: TrackEvent) => {
    for (const send of changes) send(type);
  };
  const mute = () => notify("mute"),
    unmute = () => notify("unmute");
  const hide = () => {
    if (document.hidden) stop();
  };
  let ended = false;
  function stop() {
    if (ended) return;
    ended = true;
    document.removeEventListener("visibilitychange", hide);
    track.removeEventListener("ended", stop);
    track.removeEventListener("mute", mute);
    track.removeEventListener("unmute", unmute);
    track.stop();
    notify("ended");
    changes.clear();
  }
  document.addEventListener("visibilitychange", hide);
  track.addEventListener("ended", stop);
  track.addEventListener("mute", mute);
  track.addEventListener("unmute", unmute);
  return {
    track,
    stop,
    changes,
    clear: new Set<() => void>(),
    retain() {
      owners++;
      return () => {
        if (--owners === 0) stop();
      };
    },
  };
}
type Source = ReturnType<typeof source>;
type Track = { src: Source; events: TrackEvent[] };
type Stream = { stream: MediaStream; sources: Source[] };

export function retainTrack(resources: Resources, src: Source) {
  const release = src.retain(),
    events: TrackEvent[] = [];
  const push = (event: TrackEvent) => {
    if (events.length >= 32) events.shift();
    events.push(event);
  };
  src.changes.add(push);
  return resources.add("media-track", { src, events }, () => {
    src.changes.delete(push);
    release();
  });
}
export function incomingTrack(resources: Resources, track: MediaStreamTrack) {
  return retainTrack(resources, source(track));
}
export function getTrack(resources: Resources, id: number) {
  return resources.get<Track>(id, "media-track").src.track;
}

async function recorder(src: Source, signal: AbortSignal) {
  const { track } = src;
  if (track.kind !== "audio" || track.readyState !== "live")
    throw Error("Live audio track required");
  const context = new AudioContext(),
    samples: Float32Array[] = [];
  let node: AudioWorkletNode | undefined,
    closed = false;
  const clear = () => {
    samples.length = 0;
  };
  const onChange = (event: TrackEvent) => {
    clear();
    if (event === "ended") close();
  };
  function close() {
    if (closed) return;
    closed = true;
    signal.removeEventListener("abort", close);
    src.changes.delete(onChange);
    src.clear.delete(clear);
    clear();
    node?.port.close();
    node?.disconnect();
    void context.close();
  }
  signal.addEventListener("abort", close, { once: true });
  src.changes.add(onChange);
  src.clear.add(clear);
  try {
    const url = URL.createObjectURL(
      new Blob([processor], { type: "text/javascript" }),
    );
    try {
      await context.audioWorklet.addModule(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    if (closed) throw Error("Capture ended");
    await context.resume();
    if (closed || track.readyState !== "live") throw Error("Capture ended");
    node = new AudioWorkletNode(context, "druid-capture");
    node.port.onmessage = ({ data }) => {
      if (closed || !track.enabled || track.muted) return;
      if (samples.length >= 16) samples.shift();
      samples.push(data);
    };
    context
      .createMediaStreamSource(new MediaStream([track]))
      .connect(node)
      .connect(context.destination);
    return {
      close,
      read() {
        if (closed) throw Error("Capture ended");
        const block = samples.shift();
        return block
          ? { samples: block, sampleRate: context.sampleRate }
          : undefined;
      },
    };
  } catch (error) {
    close();
    throw error;
  }
}
const constraints = (input?: MediaTrackConstraints) =>
  input?.deviceId ? { deviceId: { exact: input.deviceId } } : !!input;
function operations(resources: Resources, signal: AbortSignal, restricted: boolean) {
  const devices = () => {
    if (restricted) throw Error("Access denied");
    if (!globalThis.isSecureContext || !navigator.mediaDevices)
      throw Error("Media capture requires a secure browser context");
    return navigator.mediaDevices;
  };
  const stream = (id: number) => resources.get<Stream>(id, "media-stream");
  const track = (id: number) => resources.get<Track>(id, "media-track");
  return {
    async enumerateDevices() {
      return (await devices().enumerateDevices()).map(
        ({ deviceId, kind, groupId, label }) => ({
          deviceId,
          kind,
          groupId,
          label,
        }),
      );
    },
    async getUserMedia({ audio, video }: Constraints) {
      const api = devices();
      if (!audio && !video) throw Error("Request audio or video");
      const hardware = [audio && "microphone", video && "camera"]
        .filter(Boolean)
        .join(" and ");
      if (
        document.hidden ||
        !window.confirm(
          "Allow this App to use your " +
            hardware +
            " until stopped or hidden?",
        )
      )
        throw Error("Media permission denied");
      signal.throwIfAborted();
      let hidden = false;
      const remember = () => {
        if (document.hidden) hidden = true;
      };
      document.addEventListener("visibilitychange", remember);
      let result: MediaStream;
      try {
        result = await api.getUserMedia({
          audio: constraints(audio),
          video: constraints(video),
        });
      } finally {
        document.removeEventListener("visibilitychange", remember);
      }
      const tracks = result.getTracks();
      if (
        signal.aborted ||
        hidden ||
        document.hidden ||
        tracks.some((t) => t.readyState !== "live") ||
        (audio && !result.getAudioTracks().length) ||
        (video && !result.getVideoTracks().length)
      ) {
        tracks.forEach((t) => t.stop());
        throw Error("Capture unavailable or app inactive");
      }
      const sources = tracks.map(source),
        release = sources.map((s) => s.retain());
      return resources.add("media-stream", { stream: result, sources }, () =>
        release.forEach((fn) => fn()),
      );
    },
    streamId: (id: number) => stream(id).stream.id,
    active: (id: number) => stream(id).stream.active,
    tracks(id: number, kind?: TrackKind) {
      const handles: number[] = [];
      try {
        for (const src of stream(id).sources)
          if (!kind || src.track.kind === kind)
            handles.push(retainTrack(resources, src));
      } catch (error) {
        handles.forEach((handle) => resources.remove(handle));
        throw error;
      }
      return handles;
    },
    trackId: (id: number) => track(id).src.track.id,
    kind: (id: number) => track(id).src.track.kind as TrackKind,
    label: (id: number) => track(id).src.track.label,
    enabled: (id: number) => track(id).src.track.enabled,
    setEnabled(id: number, value: boolean) {
      const src = track(id).src;
      src.track.enabled = value;
      for (const clear of src.clear) clear();
    },
    muted: (id: number) => track(id).src.track.muted,
    readyState: (id: number) => track(id).src.track.readyState,
    pollEvent: (id: number) => track(id).events.shift(),
    stop: (id: number) => track(id).src.stop(),
    async open(id: number) {
      const reader = await recorder(track(id).src, signal);
      return resources.add("pcm-reader", reader, reader.close);
    },
    read: (id: number) =>
      resources
        .get<Awaited<ReturnType<typeof recorder>>>(id, "pcm-reader")
        .read(),
    drop: (id: number) => resources.remove(id),
  };
}
export function mediaBindings(ops: Operations<ReturnType<typeof operations>>) {
  class MediaStreamTrack extends Lease {
    async id() {
      return ops.trackId(this.key);
    }
    async kind() {
      return ops.kind(this.key);
    }
    async label() {
      return ops.label(this.key);
    }
    async enabled() {
      return ops.enabled(this.key);
    }
    async setEnabled(value: boolean) {
      return ops.setEnabled(this.key, value);
    }
    async muted() {
      return ops.muted(this.key);
    }
    async readyState() {
      return ops.readyState(this.key);
    }
    async pollEvent() {
      return ops.pollEvent(this.key);
    }
    async stop() {
      return ops.stop(this.key);
    }
  }
  function borrow(track: import("druid:openui/media-stream").MediaStreamTrack) {
    if (!(track instanceof MediaStreamTrack)) throw "Foreign track";
    return track.key;
  }
  const wrap = (
    id: number,
  ): import("druid:openui/media-stream").MediaStreamTrack =>
    new MediaStreamTrack(id, ops.drop);
  class MediaStream extends Lease {
    async id() {
      return ops.streamId(this.key);
    }
    async active() {
      return ops.active(this.key);
    }
    async getTracks() {
      return (await ops.tracks(this.key)).map(wrap);
    }
    async getAudioTracks() {
      return (await ops.tracks(this.key, "audio")).map(wrap);
    }
    async getVideoTracks() {
      return (await ops.tracks(this.key, "video")).map(wrap);
    }
  }
  class PcmReader extends Lease {
    async read() {
      return ops.read(this.key);
    }
  }
  const devices: typeof import("druid:openui/media-devices") = {
    enumerateDevices: ops.enumerateDevices,
    async getUserMedia(constraints) {
      return new MediaStream(await ops.getUserMedia(constraints), ops.drop);
    },
  };
  const streams: ResourceImports<typeof import("druid:openui/media-stream")> = {
    MediaStream,
    MediaStreamTrack,
  };
  const pcm: ResourceImports<typeof import("druid:openui/audio-capture")> = {
    PcmReader,
    async open(track) {
      return new PcmReader(await ops.open(borrow(track)), ops.drop);
    },
  };
  return {
    borrow,
    wrap,
    imports: {
      "druid:openui/media-devices": devices,
      "druid:openui/media-stream": streams,
      "druid:openui/audio-capture": pcm,
    },
  };
}
export function capture(resources: Resources, signal: AbortSignal, restricted = false) {
  const ops = operations(resources, signal, restricted);
  const api = mediaBindings(localOps(ops, signal));
  expose(api.imports["druid:openui/media-devices"], ops, signal);
  return api;
}
