const headers = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};
export default {
  publicDir: "game/target/public",
  build: { outDir: "game/target/site" },
  server: { headers },
  preview: { headers },
};
