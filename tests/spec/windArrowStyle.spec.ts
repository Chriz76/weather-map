/**
 * TODO: the size curve and the atlas mapping are covered here; a pixel-level check of the arrow
 * glyph would need a rendering harness, which does not exist yet.
 *
 * Tests for src/utils/wind/windArrowStyle.ts, the appearance shared by both wind overlays.
 */
import { windArrowStyle } from '../../src/utils/wind/windArrowStyle';

describe('windArrowStyle', () => {
  it('exposes the arrow as an inline SVG data URL', () => {
    expect(windArrowStyle.iconUrl.startsWith('data:image/svg+xml;utf8,')).toBe(true);
    expect(decodeURIComponent(windArrowStyle.iconUrl)).toContain('<svg');
  });

  it('maps the single arrow icon of the 40x80 atlas', () => {
    expect(windArrowStyle.iconMapping.arrow).toMatchObject({ x: 0, y: 0, width: 40, height: 80, mask: false });
  });

  it('keeps the icon at its minimum size in calm wind', () => {
    expect(windArrowStyle.iconSize(0)).toBe(8);
    expect(windArrowStyle.iconSize(1)).toBe(8);
  });

  it('grows with the wind speed and stops at the maximum', () => {
    const calm = windArrowStyle.iconSize(5);
    const windy = windArrowStyle.iconSize(10);

    expect(windy).toBeGreaterThan(calm);
    expect(windArrowStyle.iconSize(200)).toBe(30);
  });

  it('converts metres per second to knots', () => {
    expect(windArrowStyle.msToKnots).toBeCloseTo(1.9438445, 6);
    expect(windArrowStyle.sizeScale).toBe(0.7);
  });
});
