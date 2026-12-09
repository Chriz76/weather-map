/**
 * Wind speed bands shared by the forecast table, the legend and the GPU field shader.
 *
 * Single source of truth: the CSS class list (`css/forecast-view.css`), the palette texture of
 * the tile overlay and the band boundaries of its fragment shader are all derived from this
 * table, so a colour change cannot leave the legend, the table and the map disagreeing.
 *
 * Exported as a frozen object literal, e.g. `windBands.classFor(knots)`.
 */

/** One band of the wind scale. */
export type WindBand = {
  /** Exclusive upper bound in knots. */
  maxKn: number;
  /** CSS class of a forecast cell of this band (`css/forecast-view.css`). */
  cssClass: string;
  /** Band colour as RGB, one row of the palette texture. */
  color: readonly [number, number, number];
};

/** Highest band; open ended, so `classFor` always finds a match. */
const OPEN_BAND: WindBand = { maxKn: Number.POSITIVE_INFINITY, cssClass: 'w-over-25', color: [0, 0, 255] };

/** Bands from calm to storm, lowest first. */
const BANDS: readonly WindBand[] = [
  { maxKn: 3, cssClass: 'w-under-3', color: [230, 255, 255] },
  { maxKn: 5, cssClass: 'w-under-5', color: [0, 191, 255] },
  { maxKn: 6, cssClass: 'w-under-6', color: [0, 255, 204] },
  { maxKn: 7, cssClass: 'w-under-7', color: [0, 204, 0] },
  { maxKn: 8, cssClass: 'w-under-8', color: [153, 255, 0] },
  { maxKn: 9, cssClass: 'w-under-9', color: [255, 255, 0] },
  { maxKn: 10, cssClass: 'w-under-10', color: [209, 158, 0] },
  { maxKn: 12, cssClass: 'w-under-12', color: [255, 85, 0] },
  { maxKn: 15, cssClass: 'w-under-15', color: [255, 0, 0] },
  { maxKn: 20, cssClass: 'w-under-20', color: [255, 51, 153] },
  { maxKn: 25, cssClass: 'w-under-25', color: [153, 0, 204] },
  OPEN_BAND
];

/**
 * Upper bound of the open band in the shader.
 *
 * The fragment shader interpolates inside a band, so the last band needs a finite upper bound;
 * the value is high enough that the band coordinate never reaches it.
 */
const SHADER_OPEN_TOP_KN = 200;

/**
 * Band a wind speed falls into.
 * @param knots Wind speed in knots.
 * @returns The matching band; the open band for values beyond the scale and for `NaN`.
 */
function bandFor(knots: number): WindBand {
  return BANDS.find((band) => knots < band.maxKn) ?? OPEN_BAND;
}

/**
 * Formats a number as a GLSL float literal (`3.0`).
 * @param value Value to format.
 */
function glslFloat(value: number): string {
  return value.toFixed(1);
}

/**
 * Builds the `bandRange()` function of the field fragment shader from the band table.
 *
 * The shader needs `lo`/`hi` of the current band to interpolate continuously between two band
 * colours; deriving the piecewise lookup from {@link BANDS} removes the hand-maintained copy that
 * had to be kept in sync with the palette.
 * @returns GLSL source of the complete `bandRange()` function.
 */
function bandRangeGlsl(): string {
  const bounds = BANDS.filter((band) => Number.isFinite(band.maxKn)).map((band) => band.maxKn);
  const rows = BANDS.map((band, index) => {
    const lo = index === 0 ? 0 : bounds[index - 1] ?? 0;
    const hi = Number.isFinite(band.maxKn) ? band.maxKn : SHADER_OPEN_TOP_KN;
    const assignment = `lo = ${glslFloat(lo)}; hi = ${glslFloat(hi)}; band = ${glslFloat(index)};`;
    return index === 0 ? `  ${assignment}` : `  if (kn >= ${glslFloat(lo)}) { ${assignment} }`;
  });

  return ['void bandRange(float kn, out float lo, out float hi, out float band) {', ...rows, '}'].join('\n');
}

/**
 * Palette texture data: one RGBA texel per band, opaque.
 * @returns RGBA bytes, `BANDS.length` texels wide.
 */
function paletteData(): Uint8Array {
  const data = new Uint8Array(BANDS.length * 4);
  BANDS.forEach((band, index) => {
    data[index * 4] = band.color[0];
    data[index * 4 + 1] = band.color[1];
    data[index * 4 + 2] = band.color[2];
    data[index * 4 + 3] = 255;
  });
  return data;
}

export const windBands = {
  /** All bands, lowest first. */
  all: BANDS,
  /** Number of bands; also the width of the palette texture. */
  count: BANDS.length,
  /**
   * CSS class of the band a wind speed falls into.
   * @param knots Wind speed in knots.
   */
  classFor(knots: number): string {
    return bandFor(knots).cssClass;
  },
  /** GLSL `bandRange()` derived from {@link BANDS}. */
  bandRangeGlsl,
  /** Palette texture data derived from {@link BANDS}. */
  paletteData
} as const;
