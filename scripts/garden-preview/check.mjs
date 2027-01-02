// Run against the local preview printed by run.mjs. Studio draws its controls
// into a canvas, so inspect the composited pixels, including the game surface.
import { chromium } from "playwright";
const url = process.argv[2];
if (!url || new URL(url).hostname !== "127.0.0.1")
  throw Error("Pass the local Garden preview URL");
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || "chromium",
  args: ["--enable-gpu"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
  });
  page.on("pageerror", console.error);
  await page.goto(url);
  async function sample() {
    const png = await page.screenshot();
    return page.evaluate(async (data) => {
      const image = new Image();
      image.src = "data:image/png;base64," + data;
      await image.decode();
      const ctx = new OffscreenCanvas(1280, 800).getContext("2d");
      ctx.drawImage(image, 0, 0);
      const { data: p } = ctx.getImageData(0, 0, 1280, 800);
      function pixel(x, y, r = 41, g = 65, b = 57) {
        const i = (y * 1280 + x) * 4;
        return p[i] === r && p[i + 1] === g && p[i + 2] === b;
      }
      const shades = new Set();
      let block = 0,
        sumX = 0,
        blue = 0,
        grass = 0,
        trees = 0;
      for (let y = 270; y < 650; y += 3)
        for (let x = 350; x < 900; x += 3) {
          const i = (y * 1280 + x) * 4;
          const [r, g, b] = [p[i], p[i + 1], p[i + 2]];
          if (x < 535 && y > 500 && y < 610 && g > r && g > b) shades.add(r);
          if (r > 220 && g > 120 && b < 120) {
            block++;
            sumX += x;
          }
          if (b > 190 && r < 100 && g < 185) blue++;
          if (g > r + 20 && g > b + 20) {
            if (r > 115) grass++;
            else if (r < 100 && g < 200) trees++;
          }
        }
      return {
        garden: pixel(30, 140),
        forest: pixel(190, 105),
        shades: shades.size,
        terrain: pixel(300, 123, 164, 243, 188),
        selected: pixel(200, 123, 164, 243, 188),
        layer: pixel(18, 165),
        block,
        blockX: sumX / Math.max(1, block),
        blue,
        grass,
        trees,
      };
    }, png.toString("base64"));
  }
  async function expectFrame(label, ok, timeout = 10000) {
    const end = Date.now() + timeout;
    let frame;
    do {
      frame = await sample();
      if (ok(frame)) {
        console.log(label, frame);
        return frame;
      }
      await page.waitForTimeout(300);
    } while (Date.now() < end);
    throw Error(label + " failed " + JSON.stringify(frame));
  }
  const click = (x, y) => page.mouse.click(x, y, { delay: 120 });
  await expectFrame("Game list", (f) => f.garden);
  await click(75, 144);
  await expectFrame("Forest toolbar", (f) => f.forest, 90000);
  await expectFrame("Visible ground", (f) => f.grass > 10000 && !f.layer);
  await click(220, 110);
  await expectFrame("Forest selected", (f) => f.selected);
  await page.mouse.move(520, 440);
  await page.mouse.down();
  for (let x = 520; x <= 700; x += 10) {
    await page.mouse.move(x, 440);
    await page.waitForTimeout(70);
  }
  await page.mouse.up();
  // Leave immediately so a delayed game frame may receive Up and Leave together.
  await page.mouse.move(100, 300);
  await expectFrame("Paint Forest", (f) => f.layer && f.trees > 50);
  await click(202, 77);
  await expectFrame(
    "Undo stroke",
    (f) => !f.layer && f.grass > 10000 && f.trees === 0,
  );
  await click(202, 77);
  await expectFrame("Redo stroke", (f) => f.layer && f.trees > 50);
  // Switching from the game to Studio sends a blur before the tool command.
  await click(50, 115);
  await page.mouse.move(610, 530);
  await page.waitForTimeout(700);
  await click(610, 530);
  await expectFrame("Place block", (f) => f.block > 20);
  await click(315, 75);
  const before = await expectFrame(
    "Move gizmo",
    (f) => f.block > 20 && f.blue > 0 && f.grass > 10000,
  );
  // Drag the X axis, then check that a single undo restores the block
  // and removes the overlay, including any previous positions of its axes.
  await page.mouse.move(660, 549);
  await page.waitForTimeout(500);
  await page.mouse.down();
  await page.waitForTimeout(350);
  for (let i = 1; i <= 16; i++) {
    await page.mouse.move(660 + i * 5, 549 + i * 2);
    await page.waitForTimeout(80);
  }
  await page.mouse.up();
  await expectFrame(
    "Translate block",
    (f) => f.blockX > before.blockX + 40 && f.blue < 50,
  );
  await click(202, 77);
  await expectFrame(
    "Undo transform",
    (f) => Math.abs(f.blockX - before.blockX) < 5 && f.blue === 0 && f.layer,
  );
  await click(445, 30); // Play
  await expectFrame("Play", (f) => !f.forest && f.grass > 10000);
  await click(510, 30); // Pause
  await page.waitForTimeout(500);
  await click(570, 30); // Stop
  const restored = (f) => f.forest && f.layer && f.trees > 50 && f.block > 20;
  await expectFrame("Stop", restored);
  await click(375, 30); // Save
  await page.waitForTimeout(600);
  await click(245, 30); // New
  await expectFrame(
    "Clear project",
    (f) => f.forest && !f.layer && !f.block && !f.trees,
  );
  await click(305, 30); // Open
  await expectFrame("Reopen local project", restored);
  await click(320, 110);
  await expectFrame("Terrain selected", (f) => f.terrain);
  await click(480, 555);
  await page.mouse.move(100, 300);
  await expectFrame("Raise ground", (f) => f.shades > 25);
  await click(202, 77);
  await expectFrame("Undo terrain", (f) => f.shades < 10 && restored(f));
  await click(202, 77);
  await expectFrame("Redo terrain", (f) => f.shades > 25 && restored(f));
} finally {
  await browser.close();
}
