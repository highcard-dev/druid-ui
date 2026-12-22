import { scheduleOnReady } from "./scheduler";
import { generate, $init } from "@bytecodealliance/jco-transpile/component";

self.onmessage = async (event: MessageEvent<ArrayBuffer>) => {
  try {
    await $init;
    const result = await generate(new Uint8Array(event.data), {
      name: "client",
      instantiation: { tag: "async" },
      noTypescript: true,
      noNodejsCompat: true,
      base64Cutoff: 0,
      asyncMode: { tag: "jspi", val: { imports: ["*"], exports: ["*"] } },
    });
    for (const file of result.files) {
      if (file[0] !== "client.js") continue;
      const source = new TextDecoder().decode(file[1]);
      const updated = scheduleOnReady(source);
      if (updated !== source) file[1] = new TextEncoder().encode(updated);
    }
    self.postMessage({
      files: result.files,
      exports: result.exports,
      imports: result.imports,
    });
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
