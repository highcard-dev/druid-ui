import { inspectComponent } from "@druid-ui/build";
import { readFileSync, createReadStream } from "node:fs";
import { resolve, sep } from "node:path";
const dir = resolve(process.env.BUNDLE);
const game = process.env.GAME;
const studio = process.env.STUDIO;
const provider = await inspectComponent(readFileSync(game));
const consumer = await inspectComponent(readFileSync(studio));
const contracts = consumer.interfaces
  .filter(
    (i) =>
      i.direction === "import" &&
      provider.interfaces.some(
        (p) =>
          p.direction === "export" &&
          p.name === i.name &&
          p.digest === i.digest &&
          p.version === i.version,
      ),
  )
  .map((i) => ({ ...i, name: i.name + "@" + i.version }));
export default {
  optimizeDeps: { exclude: ["@druid-ui/host"] },
  server: {
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    },
  },
  plugins: [
    {
      name: "sample-connection",
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const url = new URL(req.url, "http://localhost");
          if (url.pathname === "/contracts.json")
            return res.end(
              JSON.stringify({
                contracts,
                provider: {
                  appId: "game",
                  name: "Sample game",
                  revision: "local",
                  digest: provider.digest,
                  wasmUrl: "/game.wasm",
                  bundleBaseUrl: "http://127.0.0.1:5327/",
                },
              }),
            );
          const file =
            url.pathname === "/studio.wasm"
              ? studio
              : url.pathname === "/game.wasm"
                ? game
                : url.pathname.endsWith(".bin")
                  ? resolve(dir, "." + url.pathname)
                  : null;
          if (
            !file ||
            (file !== studio && file !== game && !file.startsWith(dir + sep))
          )
            return next();
          res.setHeader(
            "Content-Type",
            file.endsWith(".wasm")
              ? "application/wasm"
              : "application/octet-stream",
          );
          createReadStream(file)
            .on("error", () => {
              res.statusCode = 404;
              res.end();
            })
            .pipe(res);
        });
      },
    },
  ],
};
