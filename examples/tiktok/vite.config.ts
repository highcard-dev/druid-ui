import { defineConfig, type ViteDevServer } from "vite";
import { druidUI } from "@druid-ui/build/vite";

// Vite can finish conditional requests before applying server.headers.
function isolateGameFeed({ middlewares }: Pick<ViteDevServer, "middlewares">) {
  middlewares.use((_request, response, next) => {
    response.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    response.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
    next();
  });
}

export default defineConfig({
  base: "./",
  plugins: [
    {
      name: "game-feed-isolation",
      configureServer: isolateGameFeed,
      configurePreviewServer: isolateGameFeed,
    },
    druidUI({
      entry: "guest/Cargo.toml",
      language: "rust",
      worldName: "scrolling-client",
      name: "feed",
      document: "src/feed.openui",
    }),
    druidUI({
      entry: "../starter-game/guest/Cargo.toml",
      language: "rust",
      worldName: "druid-game",
      name: "breakout",
    }),
    druidUI({
      entry: "../browser-apis/guest/invaders/Cargo.toml",
      language: "rust",
      worldName: "druid-game",
      name: "invaders",
    }),
    druidUI({
      entry: "../gamepad/guest/Cargo.toml",
      language: "rust",
      worldName: "druid-game",
      name: "arena",
    }),
  ],
  server: { host: "127.0.0.1" },
});
