/**
 * Pointer rotation of the direction glyph (`➤`).
 *
 * One formula for every place that draws the arrow, so the popup and the forecast table cannot
 * point in different directions.
 */

/**
 * Rotation in degrees for a wind direction.
 *
 * The glyph points east by default, and a wind direction is the direction the wind comes *from*,
 * so the drawable angle is `direction + 90` normalised to `0..360`.
 * @param direction Wind direction in degrees, or null when unknown.
 * @returns Rotation in degrees; 0 for an unknown direction.
 */
export function rotationDeg(direction: number | null): number {
  if (direction === null || !Number.isFinite(direction)) return 0;
  const normalized = ((direction % 360) + 360) % 360;
  return (normalized + 90) % 360;
}
