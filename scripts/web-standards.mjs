// Regenerate the subset that maps losslessly. EventTarget, consent, ownership
// and queue policy are explicit WIT adapters, not browser IDL primitives.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { parse } from "webidl2";
import assert from "node:assert/strict";
const require = createRequire(import.meta.url);
function spec(name) {
  const definitions = parse(
    readFileSync(require.resolve("@webref/idl/" + name + ".idl"), "utf8"),
  );
  return (key) => {
    const entry = definitions.find((d) => d.name === key && !d.partial);
    assert(entry, key);
    if (entry.members)
      return {
        name: key,
        members: definitions
          .filter((d) => d.name === key)
          .flatMap((d) => Array.from(d.members)),
      };
    return entry;
  };
}
const kebab = (name) =>
  name
    .replace(/([A-Z])([A-Z][a-z])/g, "$1-$2")
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase();
function check(file, generated, bindings) {
  const path = "packages/client/wit/" + file + ".wit";
  const source = readFileSync(path, "utf8");
  const pattern = /    \/\/ Begin Web IDL[\s\S]*?    \/\/ End Web IDL/;
  assert.match(source, pattern);
  const expected = source.replace(
    pattern,
    [
      "    // Begin Web IDL (scripts/web-standards.mjs)",
      ...generated.map((line) => "    " + line),
      "    // End Web IDL",
    ].join("\n"),
  );
  if (process.argv.includes("--write")) writeFileSync(path, expected);
  else
    assert.equal(
      source,
      expected,
      "Run node scripts/web-standards.mjs --write for " + file,
    );
  for (const [type, names] of bindings)
    for (const name of names.split(" ")) {
      assert(
        type.members.some((m) => m.name === name),
        type.name + "." + name,
      );
      assert(
        expected.includes(kebab(name) + ": async func("),
        file + "." + name,
      );
    }
}
const sockets = spec("websockets");
const socket = sockets("WebSocket");
const states = socket.members
  .filter((m) => m.type === "const")
  .sort((a, b) => a.value.value - b.value.value);
const primitives = {
  "unsigned short": "u16",
  boolean: "bool",
  USVString: "string",
  DOMString: "string",
};
function fields(type) {
  return type.members
    .filter((m) => m.type === "attribute" || m.type === "field")
    .map((m) => {
      const value = primitives[m.idlType.idlType];
      assert(value, m.name);
      return (
        kebab(m.name) +
        ": " +
        (m.idlType.nullable ? "option<" + value + ">" : value)
      );
    })
    .join(", ");
}
check(
  "deps/druid-browser/websocket",
  [
    "enum ready-state { " + states.map((m) => kebab(m.name)).join(", ") + " }",
    "record close-event { " + fields(sockets("CloseEvent")) + " }",
  ],
  [[socket, "url protocol readyState bufferedAmount send close"]],
);
function enumeration(type, name = kebab(type.name)) {
  return (
    "enum " + name + " { " + type.values.map((v) => v.value).join(", ") + " }"
  );
}
check(
  "canvas",
  [enumeration(spec("html")("CanvasTextAlign"), "alignment")],
  [],
);
const media = spec("mediacapture-streams");
primitives.MediaDeviceKind = "media-device-kind";
check(
  "media-devices",
  [
    enumeration(media("MediaDeviceKind")),
    "record media-device-info { " + fields(media("MediaDeviceInfo")) + " }",
  ],
  [[media("MediaDevices"), "enumerateDevices getUserMedia"]],
);
check(
  "media-stream",
  [enumeration(media("MediaStreamTrackState"))],
  [
    [media("MediaStreamTrack"), "id kind label enabled muted readyState stop"],
    [media("MediaStream"), "id active getTracks getAudioTracks getVideoTracks"],
  ],
);
const rtc = spec("webrtc");
primitives.RTCSdpType = "rtc-sdp-type";
check(
  "webrtc",
  [
    ...[
      "SdpType",
      "PeerConnectionState",
      "DataChannelState",
      "SignalingState",
      "IceConnectionState",
    ].map((name) => enumeration(rtc("RTC" + name), "rtc-" + kebab(name))),
    "record rtc-session-description-init { " +
      fields(rtc("RTCSessionDescriptionInit")).replace("type:", "%type:") +
      " }",
    "record rtc-ice-candidate-init { " +
      fields(rtc("RTCIceCandidateInit")) +
      " }",
  ],
  [
    [
      rtc("RTCPeerConnection"),
      "connectionState signalingState iceConnectionState createOffer createAnswer setLocalDescription setRemoteDescription addIceCandidate addTrack removeTrack createDataChannel close",
    ],
    [rtc("RTCRtpSender"), "replaceTrack"],
    [rtc("RTCDataChannel"), "label readyState bufferedAmount send close"],
  ],
);
