/**
 * Tests for src/utils/wind/windBands.ts.
 *
 * The table is the single source of truth for the forecast table classes, the palette texture and
 * the shader's band boundaries, so the tests pin the three derived outputs.
 */
import { windBands } from '../../src/utils/wind/windBands';

describe('windBands', () => {
  it('exposes one CSS class per band, matching css/forecast-view.css', () => {
    const classes = windBands.all.map((band) => band.cssClass);
    expect(classes).toHaveLength(windBands.count);
    expect(classes).toContain('w-under-3');
    expect(classes).toContain('w-under-25');
    expect(classes).toContain('w-over-25');
    expect(classes.every((name) => /^w-(under-\d+|over-25)$/.test(name))).toBe(true);
  });

  it('classifies with an exclusive upper bound', () => {
    expect(windBands.classFor(0)).toBe('w-under-3');
    expect(windBands.classFor(2.99)).toBe('w-under-3');
    expect(windBands.classFor(3)).toBe('w-under-5');
    expect(windBands.classFor(24.9)).toBe('w-under-25');
    expect(windBands.classFor(25)).toBe('w-over-25');
    expect(windBands.classFor(120)).toBe('w-over-25');
  });

  it('falls back to the open band for values that match no band', () => {
    expect(windBands.classFor(Number.NaN)).toBe('w-over-25');
    expect(windBands.classFor(-1)).toBe('w-under-3');
  });

  it('generates the shader band lookup from the same table', () => {
    const glsl = windBands.bandRangeGlsl();

    expect(glsl).toContain('void bandRange(float kn, out float lo, out float hi, out float band) {');
    // One assignment per band, including the unconditional base assignment of band 0.
    expect(glsl.match(/band = \d+\.0;/g)).toHaveLength(windBands.count);
    expect(glsl).toContain('if (kn >= 3.0) { lo = 3.0; hi = 5.0; band = 1.0; }');
    expect(glsl).toContain('if (kn >= 25.0) { lo = 25.0; hi = 200.0; band = 11.0; }');
    // The first band is the unconditional base every branch overrides.
    expect(glsl).toContain('\n  lo = 0.0; hi = 3.0; band = 0.0;\n');
    expect(glsl).not.toMatch(/undefined|NaN/);
  });

  it('produces an opaque palette row per band', () => {
    const data = windBands.paletteData();

    expect(data).toHaveLength(windBands.count * 4);
    for (let index = 0; index < windBands.count; index += 1) {
      expect(data[index * 4 + 3]).toBe(255);
    }
    expect(Array.from(data.slice(0, 3))).toEqual([230, 255, 255]);
    expect(Array.from(data.slice(-4, -1))).toEqual([0, 0, 255]);
  });
});
