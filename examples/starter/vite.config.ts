import { defineConfig } from "vite";
import { druidUI } from "@druid-ui/build/vite";
export default defineConfig({
  plugins: [
    druidUI({
      document: "src/settings.openui",
      entry: "guest/Cargo.toml",
      language: "rust",
      name: "index",
    }),
  ],
});
