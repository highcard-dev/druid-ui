import type { Resources } from "./resources";
import { getTrack, incomingTrack, type mediaBindings } from "./capture";
import {
  expose,
  Lease,
  localOps,
  type Operations,
  type ResourceImports,
} from "./resource-api";
import type {
  ChannelEvent,
  Data,
  MediaStreamTrack,
  PeerEvent,
  RtcIceCandidateInit,
  RtcSessionDescriptionInit,
} from "druid:openui/webrtc";

type Media = ReturnType<typeof mediaBindings>;
type Pending =
  | Exclude<PeerEvent, { tag: "track" | "data-channel" }>
  | { tag: "track"; val: number }
  | { tag: "data-channel"; val: number };
type Peer = { pc: RTCPeerConnection; events: Pending[]; close: () => void };
type Channel = { channel: RTCDataChannel; events: ChannelEvent[] };
const bytes = (value: Data) =>
  value.tag === "text"
    ? new TextEncoder().encode(value.val).length
    : value.val.length;
const description = ({ type, sdp }: RTCSessionDescriptionInit) => ({
  type,
  sdp: sdp ?? "",
});
function operations(resources: Resources, signal: AbortSignal, restricted: boolean) {
  const peer = (id: number) => resources.get<Peer>(id, "peer");
  const channel = (id: number) => resources.get<Channel>(id, "channel");
  const sender = (id: number) => resources.get<RTCRtpSender>(id, "sender");
  function register(ch: RTCDataChannel) {
    ch.binaryType = "arraybuffer";
    const events: ChannelEvent[] = [];
    const release = () => {
      ch.onopen = ch.onmessage = ch.onclose = ch.onerror = null;
      ch.close();
    };
    const emit = (event: ChannelEvent) => {
      if (
        events.length >= 64 ||
        (event.tag === "message" && bytes(event.val) > 65536)
      ) {
        events.length = 0;
        events.push({
          tag: "error",
          val: "Data channel receive limit exceeded",
        });
        release();
      } else events.push(event);
    };
    ch.onopen = () => emit({ tag: "open" });
    ch.onclose = () => emit({ tag: "close" });
    ch.onerror = () => emit({ tag: "error", val: "Data channel failed" });
    ch.onmessage = ({ data }) =>
      emit({
        tag: "message",
        val:
          typeof data === "string"
            ? { tag: "text", val: data }
            : { tag: "binary", val: new Uint8Array(data) },
      });
    return resources.add("channel", { channel: ch, events }, release);
  }
  return {
    createPeerConnection() {
      if (
        restricted ||
        !globalThis.isSecureContext ||
        document.hidden ||
        !window.confirm(
          "Allow this App to establish a peer connection and exchange data and network addresses?",
        )
      )
        throw Error("Peer permission denied");
      signal.throwIfAborted();
      const pc = new RTCPeerConnection();
      const events: Pending[] = [];
      let closed = false;
      function close() {
        if (closed) return;
        closed = true;
        pc.onicecandidate =
          pc.onconnectionstatechange =
          pc.onnegotiationneeded =
          pc.ondatachannel =
          pc.ontrack =
            null;
        // Queued resources belong to the peer until a guest polls the event.
        // Session abort releases the entire resource table independently.
        if (!signal.aborted)
          for (const e of events)
            if (e.tag === "track" || e.tag === "data-channel")
              resources.remove(e.val);
        events.length = 0;
        for (const receiver of pc.getReceivers()) receiver.track.stop();
        pc.close();
      }
      function emit(event: Pending) {
        if (closed) return;
        events.push(event);
        if (events.length > 64) {
          close();
          events.push({ tag: "error", val: "Peer event queue overflow" });
        }
      }
      pc.onconnectionstatechange = () =>
        emit({ tag: "connection-state-change", val: pc.connectionState });
      pc.onnegotiationneeded = () => emit({ tag: "negotiation-needed" });
      pc.onicecandidate = ({ candidate: c }) =>
        emit({
          tag: "ice-candidate",
          val: c
            ? {
                candidate: c.candidate,
                sdpMid: c.sdpMid ?? undefined,
                sdpMLineIndex: c.sdpMLineIndex ?? undefined,
                usernameFragment: c.usernameFragment ?? undefined,
              }
            : undefined,
        });
      pc.ondatachannel = ({ channel }) => {
        try {
          emit({ tag: "data-channel", val: register(channel) });
        } catch {
          emit({ tag: "error", val: "Channel limit reached" });
        }
      };
      pc.ontrack = ({ track }) => {
        try {
          emit({ tag: "track", val: incomingTrack(resources, track) });
        } catch {
          emit({ tag: "error", val: "Track limit reached" });
        }
      };
      return resources.add("peer", { pc, events, close }, close);
    },
    connectionState: (id: number) => peer(id).pc.connectionState,
    signalingState: (id: number) => peer(id).pc.signalingState,
    iceConnectionState: (id: number) => peer(id).pc.iceConnectionState,
    createOffer: async (id: number) =>
      description(await peer(id).pc.createOffer()),
    createAnswer: async (id: number) =>
      description(await peer(id).pc.createAnswer()),
    setLocalDescription: (id: number, d: RtcSessionDescriptionInit) =>
      peer(id).pc.setLocalDescription(d),
    setRemoteDescription: (id: number, d: RtcSessionDescriptionInit) =>
      peer(id).pc.setRemoteDescription(d),
    addIceCandidate: (id: number, c?: RtcIceCandidateInit) =>
      peer(id).pc.addIceCandidate(c),
    addTrack(id: number, handle: number) {
      const pc = peer(id).pc;
      const value = pc.addTrack(getTrack(resources, handle));
      try {
        return resources.add("sender", value);
      } catch (error) {
        pc.removeTrack(value);
        throw error;
      }
    },
    replaceTrack: (id: number, track?: number) =>
      sender(id).replaceTrack(
        track === undefined ? null : getTrack(resources, track),
      ),
    removeTrack: (id: number, handle: number) =>
      peer(id).pc.removeTrack(sender(handle)),
    pollPeer: (id: number) => peer(id).events.shift(),
    closePeer: (id: number) => peer(id).close(),
    createDataChannel: (id: number, label: string) =>
      register(peer(id).pc.createDataChannel(label)),
    label: (id: number) => channel(id).channel.label,
    readyState: (id: number) => channel(id).channel.readyState,
    bufferedAmount: (id: number) => channel(id).channel.bufferedAmount,
    send(id: number, data: Data) {
      const ch = channel(id).channel,
        size = bytes(data);
      if (ch.readyState !== "open") throw Error("Data channel is not open");
      if (size > 65536 || ch.bufferedAmount + size > 4194304)
        throw Error("Data channel send limit exceeded");
      if (data.tag === "text") ch.send(data.val);
      else ch.send(data.val.slice());
    },
    pollChannel: (id: number) => channel(id).events.shift(),
    closeChannel: (id: number) => channel(id).channel.close(),
    drop: (id: number) => resources.remove(id),
  };
}
export function rtcBindings(
  ops: Operations<ReturnType<typeof operations>>,
  media: Media,
): ResourceImports<typeof import("druid:openui/webrtc")> {
  class RtcDataChannel extends Lease {
    async label() {
      return ops.label(this.key);
    }
    async readyState() {
      return ops.readyState(this.key);
    }
    async bufferedAmount() {
      return ops.bufferedAmount(this.key);
    }
    async send(data: Data) {
      return ops.send(this.key, data);
    }
    async pollEvent() {
      return ops.pollChannel(this.key);
    }
    async close() {
      return ops.closeChannel(this.key);
    }
  }
  class RtcRtpSender extends Lease {
    async replaceTrack(track?: MediaStreamTrack) {
      return ops.replaceTrack(this.key, track && media.borrow(track));
    }
  }
  class RtcPeerConnection extends Lease {
    async connectionState() {
      return ops.connectionState(this.key);
    }
    async signalingState() {
      return ops.signalingState(this.key);
    }
    async iceConnectionState() {
      return ops.iceConnectionState(this.key);
    }
    async createOffer() {
      return ops.createOffer(this.key);
    }
    async createAnswer() {
      return ops.createAnswer(this.key);
    }
    async setLocalDescription(d: RtcSessionDescriptionInit) {
      return ops.setLocalDescription(this.key, d);
    }
    async setRemoteDescription(d: RtcSessionDescriptionInit) {
      return ops.setRemoteDescription(this.key, d);
    }
    async addIceCandidate(candidate?: RtcIceCandidateInit) {
      return ops.addIceCandidate(this.key, candidate);
    }
    async addTrack(track: MediaStreamTrack) {
      return new RtcRtpSender(
        await ops.addTrack(this.key, media.borrow(track)),
        ops.drop,
      );
    }
    async removeTrack(sender: import("druid:openui/webrtc").RtcRtpSender) {
      if (!(sender instanceof RtcRtpSender)) throw "Foreign sender";
      return ops.removeTrack(this.key, sender.key);
    }
    async createDataChannel(label: string) {
      return new RtcDataChannel(
        await ops.createDataChannel(this.key, label),
        ops.drop,
      );
    }
    async pollEvent(): Promise<PeerEvent | undefined> {
      const event = await ops.pollPeer(this.key);
      if (event?.tag === "track")
        return { tag: "track", val: media.wrap(event.val) };
      if (event?.tag === "data-channel")
        return {
          tag: "data-channel",
          val: new RtcDataChannel(event.val, ops.drop),
        };
      return event;
    }
    async close() {
      return ops.closePeer(this.key);
    }
  }
  return {
    RtcPeerConnection,
    RtcDataChannel,
    RtcRtpSender,
    async createPeerConnection() {
      return new RtcPeerConnection(await ops.createPeerConnection(), ops.drop);
    },
  };
}
export function webrtc(
  resources: Resources,
  signal: AbortSignal,
  media: Media,
  restricted = false,
) {
  const ops = operations(resources, signal, restricted);
  return expose(rtcBindings(localOps(ops, signal), media), ops, signal);
}
