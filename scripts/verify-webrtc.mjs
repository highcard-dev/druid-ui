import { build } from "esbuild";
import { chromium } from "playwright";
import assert from "node:assert/strict";
const bundle = await build({
  stdin: {
    contents: `
import {createBrowserInterop} from "./packages/host/src/bridge/browser";
const ctl=new AbortController();
const original=RTCPeerConnection;
const peers=[];
window.RTCPeerConnection=class extends original{
 constructor(...args){super(...args);peers.push(this)}
};
const {imports}=createBrowserInterop(ctl.signal);
window.fixture={rtc:imports["druid:openui/webrtc"],devices:imports["druid:openui/media-devices"],ctl,peers};
`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
});
const browser = await chromium.launch({
  args: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
    "--autoplay-policy=no-user-gesture-required",
  ],
});
try {
  const page = await browser.newPage();
  await page.route("https://localhost/", (r) =>
    r.fulfill({ contentType: "text/html", body: "<p>Peer test</p>" }),
  );
  await page.goto("https://localhost/");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  page.once("dialog", (d) => d.dismiss());
  await assert.rejects(
    page.evaluate(() => window.fixture.rtc.createPeerConnection()),
    /permission denied/,
  );
  assert.equal(await page.evaluate(() => window.fixture.peers.length), 0);
  page.on("dialog", (d) => d.accept());
  const result = await page.evaluate(async () => {
    const { rtc, devices, ctl, peers } = window.fixture;
    const a = await rtc.createPeerConnection(),
      b = await rtc.createPeerConnection();
    const stream = await devices.getUserMedia({ video: {} });
    const [camera] = await stream.getVideoTracks();
    const sender = await a.addTrack(camera);
    const channel = await a.createDataChannel("test");
    const offer = await a.createOffer();
    if (offer.type !== "offer" || (await a.signalingState()) !== "stable")
      throw Error("createOffer implicitly set SDP");
    await a.setLocalDescription(offer);
    await b.setRemoteDescription(offer);
    const answer = await b.createAnswer();
    if (answer.type !== "answer") throw Error("missing answer");
    await b.setLocalDescription(answer);
    await a.setRemoteDescription(answer);
    let remote,
      track,
      connected = false,
      sent = false,
      ice = 0;
    const received = [];
    for (
      let i = 0;
      i < 800 && !(connected && received.length === 2 && track);
      i++
    ) {
      for (const [pc, other] of [
        [a, b],
        [b, a],
      ]) {
        const event = await pc.pollEvent();
        if (event?.tag === "ice-candidate") {
          if (event.val) {
            if (typeof event.val.candidate !== "string")
              throw Error("untyped ICE");
            ice++;
          }
          await other.addIceCandidate(event.val);
        }
        if (
          event?.tag === "connection-state-change" &&
          event.val === "connected"
        )
          connected = true;
        if (event?.tag === "track") track = event.val;
        if (event?.tag === "data-channel") remote = event.val;
        if (event?.tag === "error") throw Error(event.val);
      }
      if (!sent && (await channel.readyState()) === "open") {
        if (
          !(await channel
            .send({ tag: "binary", val: new Uint8Array(65537) })
            .then(
              () => false,
              () => true,
            ))
        )
          throw Error("oversize send");
        await channel.send({ tag: "text", val: "hello" });
        await channel.send({ tag: "binary", val: new Uint8Array([0, 2, 255]) });
        sent = true;
      }
      const e = await remote?.pollEvent();
      if (e?.tag === "message")
        received.push(e.val.tag === "text" ? e.val.val : Array.from(e.val.val));
      if (e?.tag === "error") throw Error(e.val);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const kind = await track?.kind(),
      label = await remote?.label();
    await sender.replaceTrack(undefined);
    await a.removeTrack(sender);
    await channel.close();
    await a.close();
    const state = await a.connectionState();
    if ((await camera.readyState()) !== "live")
      throw Error("peer closed the caller's device");
    await camera.stop();
    b[Symbol.dispose]();
    ctl.abort();
    return {
      received,
      connected,
      kind,
      label,
      state,
      ice: ice > 0,
      released: peers.every((p) => p.connectionState === "closed"),
    };
  });
  assert.deepEqual(result, {
    received: ["hello", [0, 2, 255]],
    connected: true,
    kind: "video",
    label: "test",
    state: "closed",
    ice: true,
    released: true,
  });
  console.log(
    "WebRTC descriptions, candidates, tracks, text, bytes and disposal passed",
  );
} finally {
  await browser.close();
}
