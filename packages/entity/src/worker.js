// No game, DOM, WebGPU or network imports are passed to downloaded code.
let guest;
self.onmessage = async ({ data }) => {
  if (data.bytes) {
    const hash = Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", data.bytes)),
      (n) => n.toString(16).padStart(2, "0"),
    ).join("");
    if (hash !== data.digest) throw Error("Client behavior digest mismatch");
    const module = await WebAssembly.compile(data.bytes);
    if (WebAssembly.Module.imports(module).length)
      throw Error("Guest imports denied");
    guest = (await WebAssembly.instantiate(module, {})).exports;
    if (guest.describe() !== 2 || guest.memory.buffer.byteLength > 16777216)
      throw Error("Invalid client behavior");
    postMessage({ ready: true });
    return;
  }
  const results = data.events.map((e) => {
    const v = guest.process(e.state, e.action, 0, 0);
    return { action: Number((v >> 32n) & 255n), value: Number(v >> 40n) };
  });
  postMessage({ results });
};
