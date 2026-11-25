import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
mkdirSync(".verification", { recursive: true });
for (const [name, source] of [
  ["breakout", "examples/starter-game/guest/src/game.rs"],
  ["invaders", "examples/browser-apis/guest/src/invaders/game.rs"],
  ["capabilities", "examples/game-support/simulation.rs"],
  ["layout", "examples/starter-game/guest/src/layout.rs"],
]) {
  const output = `.verification/${name}-simulation-tests`;
  execFileSync("rustc", ["--edition=2021", "--test", source, "-o", output], {
    stdio: "inherit",
  });
  execFileSync(output, [], { stdio: "inherit" });
}
