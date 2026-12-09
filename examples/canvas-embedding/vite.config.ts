import { defineConfig } from "vite";
import { druidUI } from "@druid-ui/build/vite";
export default defineConfig({
  plugins: [
    druidUI({
      entry: "guest/Cargo.toml",
      language: "rust",
      name: "app",
      document: "src/view.openui",
    }),
    druidUI({
      entry: "../starter-game/guest/Cargo.toml",
      language: "rust",
      wit: "../starter-game/world.wit",
      name: "game",
    }),
  ],
});
