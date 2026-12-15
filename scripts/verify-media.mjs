import { build } from "esbuild";
import { chromium } from "playwright";
import assert from "node:assert/strict";
const bundle = await build({
  stdin: {
    contents: `
import {transmit} from './examples/microphone.mjs';
import {capture} from './packages/host/src/bridge/browser/capture';
import {Resources} from './packages/host/src/bridge/browser/resources';
const ctl=new AbortController();
const resources=new Resources(ctl.signal);
window.fixture={transmit,...capture(resources,ctl.signal),resources,ctl};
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
  await page.route("https://localhost/", (route) =>
    route.fulfill({ contentType: "text/html", body: "<button>Start</button>" }),
  );
  await page.goto("https://localhost/");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  page.once("dialog", (d) => d.dismiss());
  assert.equal(
    await page.evaluate(() =>
      window.fixture.devices.microphone().then(
        () => false,
        () => true,
      ),
    ),
    true,
  );
  page.on("dialog", (d) => d.accept());
  const received = new Promise((resolve, reject) => {
    page
      .routeWebSocket("wss://localhost/samples", (socket) => {
        socket.onMessage((data) => resolve(data));
      })
      .catch(reject);
  });
  await page.evaluate(async () => {
    const { devices, streams, transmit, resources } = window.fixture;
    const ctl = new AbortController();
    let socket,
      closed = false,
      track;
    const bridge = {
      async connect(url) {
        socket = new WebSocket(url);
        await new Promise((resolve, reject) => {
          socket.onopen = resolve;
          socket.onerror = reject;
        });
        return { id: 1 };
      },
      send(id, frame) {
        if (id !== 1 || frame.tag !== "binary") throw Error("invalid frame");
        socket.send(frame.val);
        ctl.abort();
      },
      close(id, code, reason) {
        socket.close(code, reason);
        closed = true;
      },
    };
    const mic = {
      async microphone() {
        const handle = await devices.microphone();
        track = resources.get(handle, "capture").stream.getAudioTracks()[0];
        return handle;
      },
    };
    const timer = setTimeout(() => ctl.abort(), 10000);
    try {
      await transmit(
        {
          "druid:browser/websocket": bridge,
          "druid:openui/media-devices": mic,
          "druid:openui/media-stream": streams,
        },
        "wss://localhost/samples",
        ctl.signal,
      );
    } finally {
      clearTimeout(timer);
    }
    if (!closed || track.readyState !== "ended") throw Error("capture leaked");
  });
  assert.equal(
    (
      await Promise.race([
        received,
        new Promise((_, reject) =>
          AbortSignal.timeout(5000).addEventListener("abort", () =>
            reject(Error("missing PCM frame")),
          ),
        ),
      ])
    ).byteLength,
    4096,
  );
  console.log("PASS captured PCM over a Playwright-routed WSS socket");
  const result = await page.evaluate(async () => {
    const { devices, streams, resources, ctl } = window.fixture;
    const mic = await devices.microphone();
    const inputs = await devices.audioInputs();
    const track = resources.get(mic, "capture").stream.getAudioTracks()[0];
    let block;
    for (let i = 0; i < 100 && !block; i++) {
      await new Promise((r) => setTimeout(r, 25));
      block = await streams.read(mic);
    }
    await streams.mute(mic, true);
    const muted = !track.enabled && !(await streams.read(mic));
    await streams.stop(mic);
    const revoked = await devices.microphone(inputs[0].id);
    const old = resources.get(revoked, "capture").stream.getAudioTracks()[0];
    old.dispatchEvent(new Event("ended"));
    if (
      old.readyState !== "ended" ||
      !(await streams.read(revoked).then(
        () => false,
        () => true,
      ))
    )
      throw Error("revocation did not stop capture");
    await streams.stop(revoked);
    const second = await devices.microphone(inputs[0].id);
    const next = resources.get(second, "capture").stream.getAudioTracks()[0];
    ctl.abort();
    return [block?.samples.length, muted, track.readyState, next.readyState];
  });
  assert.deepEqual(result, [1024, true, "ended", "ended"]);
  console.log("Media capture fixture passed");
} finally {
  await browser.close();
}
