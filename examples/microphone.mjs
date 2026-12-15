// Call after the user selects a trusted destination. Each WSS message
// contains one mono Float32 PCM block at the agreed sample rate.
export async function transmit(imports, url, signal) {
  signal.throwIfAborted();
  if (new URL(url).protocol !== "wss:") throw Error("Use WSS");
  const owned = [];
  function own(resource) {
    owned.push(resource);
    return resource;
  }
  try {
    const stream = own(
      await imports["druid:openui/media-devices"].getUserMedia({ audio: {} }),
    );
    const track = own((await stream.getAudioTracks())[0]);
    const reader = own(await imports["druid:openui/audio-capture"].open(track));
    const socket = own(
      await imports["druid:browser/websocket"].connect(url, []),
    );
    while (!signal.aborted) {
      const block = await reader.read();
      if (block)
        await socket.send({
          tag: "binary",
          val: new Uint8Array(
            block.samples.buffer,
            block.samples.byteOffset,
            block.samples.byteLength,
          ),
        });
      else await new Promise((resolve) => setTimeout(resolve, 10));
    }
    await socket.close(1000, "stopped");
  } finally {
    for (const item of owned.reverse()) item[Symbol.dispose]();
  }
}
