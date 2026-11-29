import { generateGuestTypes } from "@bytecodealliance/jco-transpile";
import { writeFile } from "node:fs/promises";

const files = await generateGuestTypes("wit", { worldName: "platform-bindings" });
const api = new TextDecoder().decode(files["interfaces/druid-platform-api.d.ts"]);
await writeFile("api.d.ts", api.replace(/[ \t]+$/gm, ""));
