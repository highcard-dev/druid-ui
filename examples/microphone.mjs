// Call after the user selects a trusted destination. The host supplies the
// confirmed WebSocket bridge. Each binary message contains one Float32 PCM block.
export async function transmit(imports, url, signal) {
  signal.throwIfAborted();
  if (new URL(url).protocol !== "wss:") throw Error("Use WSS");
  const ws = imports["druid:browser/websocket"];
  const stream = imports["druid:openui/media-stream"];
  const mic = await imports["druid:openui/media-devices"].microphone();
  try {
    const { id } = await ws.connect(url, []);
    try {
      while (!signal.aborted) {
        const block = await stream.read(mic);
        if (block)
          await ws.send(id, {
            tag: "binary",
            val: new Uint8Array(
              block.samples.buffer,
              block.samples.byteOffset,
              block.samples.byteLength,
            ),
          });
        else await new Promise((resolve) => setTimeout(resolve, 10));
      }
    } finally {
      await ws.close(id, 1000, "stopped");
    }
  } finally {
    await stream.stop(mic);
  }
}
