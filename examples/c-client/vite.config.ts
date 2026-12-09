import { defineConfig } from "vite";
import { druidUI } from "@druid-ui/build/vite";
export default defineConfig({
  plugins: [
    druidUI({
      document: "src/view.openui",
      entry: "guest/main.c",
      language: "c",
      name: "index",

    }),
  ],
});
