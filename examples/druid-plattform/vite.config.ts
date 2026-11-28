import { defineConfig } from "vite";
import { druidUI } from "@druid-ui/build/vite";
export default defineConfig({
  plugins: [
    druidUI({ document: "src/view.openui", entry: "src/client/index.ts" }),
  ],
});
