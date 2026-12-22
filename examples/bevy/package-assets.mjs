import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
// Reuse the locked Bevy typeface without embedding it in the guest.
const { packages } = JSON.parse(readFileSync(0, "utf8"));
const source = dirname(
  packages.find((pkg) => pkg.name === "bevy_text").manifest_path,
);
const font = readFileSync(join(source, "src/FiraMono-subset.ttf"));
const hash = createHash("sha256").update(font).digest();
const url = "/hud-" + hash.toString("hex") + ".ttf";
writeFileSync("game/target/public" + url, font);
copyFileSync("FiraMono-LICENSE", "game/target/public/FiraMono-LICENSE");
writeFileSync(
  "game/target/assets.json",
  JSON.stringify({
    "hud.ttf": { url, integrity: "sha256-" + hash.toString("base64") },
  }),
);
