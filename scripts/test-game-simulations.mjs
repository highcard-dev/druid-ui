import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
mkdirSync(".verification", { recursive: true });
for (const [name, source] of [
  ["sunwake", "examples/bevy/game/src/race.rs"],
  ["breakout", "examples/breakout/guest/src/game.rs"],
  ["invaders", "examples/browser-apis/guest/src/invaders/game.rs"],
  ["capabilities", "examples/game-support/simulation.rs"],
  ["layout", "examples/breakout/guest/src/layout.rs"],
]) {
  const output = `.verification/${name}-simulation-tests`;
  execFileSync("rustc", ["--edition=2021", "--test", source, "-o", output], {
    stdio: "inherit",
  });
  execFileSync(output, [], { stdio: "inherit" });
}
