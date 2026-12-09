/**
 * Appearance of the wind arrow shared by both deck.gl overlays.
 *
 * `windArrowOverlayView` (raster providers, PMTiles archive) and `windTileOverlayView` (tile
 * providers, decoded pyramid) draw the same icon, so the glyph, the atlas mapping and the
 * speed-to-size curve live here once instead of in both views.
 *
 * Exported as a frozen object literal so call sites stay explicit, e.g.
 * `windArrowStyle.iconSize(speed)`. The data URL is built once at module load - the raster view
 * used to rebuild and re-encode the SVG on every sub layer render.
 */

/** 1 m/s in knots. */
const MS_TO_KNOTS = 1.9438445;

/** Uniform scale applied to the arrow icon; values below 1 shrink length and stroke together. */
const ARROW_SIZE_SCALE = 0.7;

/** Size of the icon at or below {@link ICON_SIZE_BASE_KNOTS}, in pixels. */
const ICON_MIN_SIZE = 8;
/** Upper bound of the size curve, in pixels. */
const ICON_MAX_SIZE = 30;
/** Wind speed from which the icon starts growing, in knots. */
const ICON_SIZE_BASE_KNOTS = 3;
/** Pixels added per unit of `sqrt(knots - base)`. */
const ICON_SIZE_GROWTH = 4.8;

/** Arrow glyph: white outline with a soft glow, so it stays legible on every band colour. */
const ARROW_SVG = `
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 80" width="40" height="80">
    <defs>
      <filter id="windArrowGlow" x="-100%" y="-100%" width="300%" height="300%">
        <feGaussianBlur in="SourceGraphic" stdDeviation="2.5" result="blur" />
        <feComponentTransfer in="blur" result="boost">
          <feFuncA type="linear" slope="3"/>
        </feComponentTransfer>
        <feMerge>
          <feMergeNode in="boost" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
    </defs>
    <g filter="url(#windArrowGlow)">
      <path d="M 7 22 L 20 8 L 33 22 M 20 8 L 20 72" fill="none" stroke="#ffffff" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" />
    </g>
    <path d="M 7 22 L 20 8 L 33 22 M 20 8 L 20 72" fill="none" stroke="#1c1e22" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" />
  </svg>
`;

/** Atlas mapping of the single arrow icon (40 x 80 px, no mask). */
const ICON_MAPPING = { arrow: { x: 0, y: 0, width: 40, height: 80, mask: false } } as const;

/**
 * Icon size in pixels for a wind speed.
 *
 * Grows with the square root of the speed so the visual area scales roughly linearly, and stops
 * at {@link ICON_MAX_SIZE} to keep dense areas readable.
 * @param speedMs Wind speed in m/s, as delivered by the tile decoder.
 * @returns Icon size in pixels.
 */
function iconSize(speedMs: number): number {
  const knots = speedMs * MS_TO_KNOTS;
  const growth = Math.sqrt(Math.max(0, knots - ICON_SIZE_BASE_KNOTS)) * ICON_SIZE_GROWTH;
  return Math.min(Math.max(ICON_MIN_SIZE, ICON_MIN_SIZE + growth), ICON_MAX_SIZE);
}

export const windArrowStyle = {
  /** Data URL of the arrow atlas. */
  iconUrl: `data:image/svg+xml;utf8,${encodeURIComponent(ARROW_SVG)}`,
  /** Atlas mapping that matches {@link windArrowStyle.iconUrl}. */
  iconMapping: ICON_MAPPING,
  /** Deck.gl `sizeScale` of the icon layer. */
  sizeScale: ARROW_SIZE_SCALE,
  /** Conversion factor from m/s to knots, also used by the field shader. */
  msToKnots: MS_TO_KNOTS,
  iconSize
} as const;
