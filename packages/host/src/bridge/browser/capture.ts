import type { Resources } from "./resources";

interface Capture {
  stream: MediaStream;
  samples: Float32Array[];
  sampleRate: number;
  muted: boolean;
}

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

export function capture(resources: Resources, signal: AbortSignal) {
  const get = (id: number) => resources.get<Capture>(id, "capture");
  const devices = () => {
    if (!globalThis.isSecureContext || !navigator.mediaDevices)
      throw new Error("Media capture requires a secure browser context");
    return navigator.mediaDevices;
  };
  return {
    devices: {
      async audioInputs() {
        return (await devices().enumerateDevices())
          .filter(device => device.kind === "audioinput")
          .map(({ deviceId: id, label }) => ({ id, label }));
      },
      async microphone(deviceId?: string) {
        const api = devices();
        if (document.hidden || !window.confirm("Allow this App to capture microphone audio until stopped or hidden?"))
          throw new Error("Microphone permission denied");
        const stream = await api.getUserMedia({ audio: deviceId ? { deviceId: { exact: deviceId } } : true, video: false });
        let context: AudioContext | undefined;
        let node: AudioWorkletNode | undefined;
        let closed = false;
        const stop = () => {
          if (closed) return;
          closed = true;
          signal.removeEventListener("abort", stop);
          stream.getTracks().forEach(track => track.removeEventListener("ended", stop));
          document.removeEventListener("visibilitychange", hide);
          stream.getTracks().forEach(track => track.stop());
          node?.port.close();
          node?.disconnect();
          void context?.close();
        };
        const hide = () => { if (document.hidden) stop(); };
        try {
          signal.throwIfAborted();
          if (document.hidden) throw new Error("App inactive");
          document.addEventListener("visibilitychange", hide);
          signal.addEventListener("abort", stop, {once:true});
          const track = stream.getAudioTracks()[0];
          if (!track) throw new Error("Audio input unavailable");
          track.addEventListener("ended", stop, {once:true});
          context = new AudioContext();
          const url = URL.createObjectURL(new Blob([processor],{type:"text/javascript"}));
          try { await context.audioWorklet.addModule(url); }
          finally { URL.revokeObjectURL(url); }
          await context.resume();
          if (closed || track.readyState !== "live") throw new Error("Microphone unavailable");
          const state: Capture = {stream, samples:[], sampleRate:context.sampleRate, muted:false};
          node = new AudioWorkletNode(context,"druid-capture");
          node.port.onmessage = ({ data }) => {
            if (state.muted || closed) return;
            if (state.samples.length >= 16) state.samples.shift();
            state.samples.push(data);
          };
          context.createMediaStreamSource(stream).connect(node).connect(context.destination);
          return resources.add("capture",state,stop);
        } catch(error) { stop(); throw error; }
      },
    },
    streams: {
      async read(id:number) {
        const state = get(id);
        if (!state.stream.active) throw new Error("Capture ended");
        const samples=state.samples.shift();
        return samples ? { samples, sampleRate:state.sampleRate } : undefined;
      },
      async mute(id:number,muted:boolean) {
        const state=get(id);
        state.muted=muted;
        state.samples.length=0;
        state.stream.getTracks().forEach(track=>{track.enabled=!muted});
      },
      async stop(id:number) { get(id); resources.remove(id); },
    }
  };
}
