import { build } from "esbuild";
import { chromium } from "playwright";
import assert from "node:assert/strict";
const bundle = await build({
  stdin: {
    contents: `
import {transmit} from "./examples/microphone.mjs";
import {createBrowserInterop} from "./packages/host/src/bridge/browser";
import {createWebSocketImports} from "./packages/host/src/bridge/browser/websocket";
const ctl=new AbortController();
const original=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
const tracks=[];
navigator.mediaDevices.getUserMedia=async c=>{const s=await original(c);tracks.push(...s.getTracks());return s};
const imports={...createBrowserInterop(ctl.signal).imports,...createWebSocketImports(ctl.signal,async()=>{})};
window.fixture={transmit,imports,ctl,tracks,devices:imports["druid:openui/media-devices"],pcm:imports["druid:openui/audio-capture"]};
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
    r.fulfill({ contentType: "text/html", body: "<button>Start</button>" }),
  );
  await page.goto("https://localhost/");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  page.once("dialog", (d) => d.dismiss());
  await assert.rejects(
    page.evaluate(() => window.fixture.devices.getUserMedia({ audio: {} })),
    /permission denied/,
  );
  assert.equal(await page.evaluate(() => window.fixture.tracks.length), 0);
  page.on("dialog", (d) => d.accept());
  await assert.rejects(
    page.evaluate(() => window.fixture.devices.getUserMedia({})),
    /Request audio or video/,
  );
  await assert.rejects(
    page.evaluate(() =>
      window.fixture.devices.getUserMedia({
        audio: { deviceId: "missing-device" },
      }),
    ),
  );
  let received;
  await page.routeWebSocket("wss://localhost/samples", (socket) =>
    socket.onMessage((data) => {
      received = data;
      void page.evaluate(() => window.transfer.abort());
    }),
  );
  await page.evaluate(async () => {
    const { transmit, imports } = window.fixture;
    window.transfer = new AbortController();
    const timer = setTimeout(() => window.transfer.abort(), 5000);
    try {
      await transmit(
        imports,
        "wss://localhost/samples",
        window.transfer.signal,
      );
    } finally {
      clearTimeout(timer);
    }
  });
  assert.equal(received?.length, 4096);
  const result = await page.evaluate(async () => {
    const { tracks, devices, pcm, ctl } = window.fixture;
    if (tracks.some((t) => t.readyState !== "ended"))
      throw Error("sample transfer leaked hardware");
    const inputs = await devices.enumerateDevices();
    const deviceId = inputs.find((d) => d.kind === "audioinput").deviceId;
    const stream = await devices.getUserMedia({
      audio: { deviceId },
      video: {},
    });
    const [audio] = await stream.getAudioTracks(),
      [video] = await stream.getVideoTracks();
    if (
      (await audio.kind()) !== "audio" ||
      (await video.kind()) !== "video" ||
      !(await stream.active())
    )
      throw Error("wrong tracks");
    if (
      !(await pcm.open(video).then(
        () => false,
        () => true,
      ))
    )
      throw Error("video accepted by PCM");
    const reader = await pcm.open(audio);
    await audio.setEnabled(false);
    if ((await audio.enabled()) || (await reader.read()))
      throw Error("muted samples");
    await audio.setEnabled(true);
    const native = tracks.find(
      (t) => t.kind === "audio" && t.readyState === "live",
    );
    native.dispatchEvent(new Event("ended"));
    if (
      !(await reader.read().then(
        () => false,
        () => true,
      ))
    )
      throw Error("revoked microphone still active");
    const event = await audio.pollEvent();
    stream[Symbol.dispose]();
    const retained = await video.readyState();
    await video.stop();
    const stopped = await video.readyState();
    const pending = await devices.getUserMedia({ audio: {} });
    if (!(await pending.active())) throw Error("inactive microphone");
    ctl.abort();
    return [
      event,
      retained,
      stopped,
      tracks.every((t) => t.readyState === "ended"),
    ];
  });
  assert.deepEqual(result, ["ended", "live", "ended", true]);
  console.log("Media devices, tracks, PCM and WebSocket transfer passed");
} finally {
  await browser.close();
}
