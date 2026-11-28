import { defineConfig } from "vite";
import { druidUI } from "@druid-ui/build/vite";
import { guests } from "./guests.mjs";

export default defineConfig({
  plugins: guests.map((guest) => druidUI(guest)),
  server: { host: "127.0.0.1" },
});
