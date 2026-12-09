/** Rescale a normalized gamepad axis outside the deadzone. */
export function deadzone(value: number, threshold = 0.15): number {
  if (!(threshold >= 0 && threshold < 1))
    throw new RangeError("Deadzone must be between 0 and 1");
  if (!Number.isFinite(value)) return 0;
  const magnitude = Math.min(1, Math.abs(value));
  return magnitude <= threshold
    ? 0
    : (Math.sign(value) * (magnitude - threshold)) / (1 - threshold);
}
