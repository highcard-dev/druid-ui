import { buildWasm } from "@druid-ui/build";
import { guests } from "../guests.mjs";

for (const guest of guests)
  await buildWasm({ ...guest, outDir: "public/client" });
