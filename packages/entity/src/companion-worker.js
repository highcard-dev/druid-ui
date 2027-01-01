import { generate, $init } from "@bytecodealliance/jco-transpile/component";
self.onmessage = async ({ data }) => {
  try {
    await $init;
    const { files } = await generate(new Uint8Array(data), {
      name: "companion",
      instantiation: { tag: "sync" },
      noTypescript: true,
      noNodejsCompat: true,
      base64Cutoff: 0,
    });
    self.postMessage({ files });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
