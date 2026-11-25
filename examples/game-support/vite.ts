import { defineConfig } from "vite";
import { druidUI } from "@druid-ui/build/vite";
export default defineConfig({
  base: "./",
  plugins: [
    druidUI({
      entry: "guest/Cargo.toml",
      language: "rust",
      worldName: "druid-game",
      name: "game",
    }),
  ],
  server: { host: "127.0.0.1" },
});
