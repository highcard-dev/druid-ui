import type { GamepadState } from "@druid-ui/client/types";

const unit = (n: number) =>
  Number.isFinite(n) ? Math.max(-1, Math.min(1, n)) : 0;
export function sampleGamepads(active: boolean): GamepadState[] {
  if (!active || !navigator.getGamepads) return [];
  try {
    return [...navigator.getGamepads()].flatMap((gamepad) =>
      gamepad?.connected
        ? [
            {
              index: gamepad.index,
              id: gamepad.id,
              mapping: gamepad.mapping,
              timestamp: gamepad.timestamp,
              axes: Float32Array.from(gamepad.axes, unit),
              buttons: gamepad.buttons.map((button) => ({
                value: Math.max(0, unit(button.value)),
                pressed: button.pressed,
                touched: button.touched,
              })),
            },
          ]
        : [],
    );
  } catch {
    return [];
  } // Permissions Policy may deny access even when the API exists.
}
