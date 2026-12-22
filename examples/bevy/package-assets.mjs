import { readFileSync, copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
// Reuse the locked Bevy typeface without embedding it in the guest.
const { packages } = JSON.parse(readFileSync(0, "utf8"));
const source = dirname(
  packages.find((pkg) => pkg.name === "bevy_text").manifest_path,
);
copyFileSync(
  join(source, "src/FiraMono-subset.ttf"),
  "game/target/public/hud.ttf",
);
copyFileSync("FiraMono-LICENSE", "game/target/public/FiraMono-LICENSE");
