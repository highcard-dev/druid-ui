import { expect, it } from "vitest";
import { needsSnapshot, type BrowserState } from "./session";
it("suppresses duplicate idle snapshots but forwards transitions and gamepad samples", () => {
  const idle: BrowserState = {
    kind: "browser-state",
    fullscreen: { active: false, supported: true },
    pointerLock: { active: false, supported: true, region: undefined },
    gamepads: [],
  };
  expect(needsSnapshot(undefined, idle)).toBe(true);
  expect(needsSnapshot(idle, structuredClone(idle))).toBe(false);
  const locked = {
    ...idle,
    pointerLock: { ...idle.pointerLock, active: true, region: "world" },
  };
  expect(needsSnapshot(idle, locked)).toBe(true);
  expect(
    needsSnapshot(locked, {
      ...locked,
      pointerLock: { ...locked.pointerLock, region: "menu" },
    }),
  ).toBe(true);
  expect(
    needsSnapshot(idle, {
      ...idle,
      fullscreen: { active: true, supported: true },
    }),
  ).toBe(true);
  const pad = {
    ...idle,
    gamepads: [
      {
        index: 0,
        id: "pad",
        timestamp: 0,
        mapping: "",
        axes: new Float32Array(),
        buttons: [],
      },
    ],
  };
  expect(needsSnapshot(pad, pad)).toBe(true);
  expect(needsSnapshot(pad, idle)).toBe(true);
});
