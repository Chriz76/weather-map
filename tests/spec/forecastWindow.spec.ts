/**
 * Tests for src/utils/time/forecastWindow.ts.
 *
 * The window rules decide which table columns exist, so the edge cases (mixed key precision,
 * out-of-window steps, nothing left after trimming) are pinned here.
 */
import { describe, expect, it } from 'vitest';
import * as forecastWindow from '../../src/utils/time/forecastWindow';
import type { ForecastItem } from '../../src/types';

/** One point step of the series. */
function step(fullKey: string, wind: number): ForecastItem {
  return { hour: fullKey, wind, gust: wind + 5, direction: 200, fullKey };
}

describe('forecastWindow.clampToModelWindow', () => {
  it('returns the input when the run publishes no timestamps', () => {
    const items = [step('20261209_12', 10)];

    expect(forecastWindow.clampToModelWindow(items, [])).toBe(items);
  });

  it('keeps only the steps inside the published window', () => {
    const items = [
      step('20261209_09', 8),   // before the run
      step('20261209_12', 10),
      step('20261209_15', 12),
      step('20261209_18', 14)   // after the last frame
    ];

    const result = forecastWindow.clampToModelWindow(items, ['20261209_12', '20261209_15']);

    expect(result.map((item) => item.fullKey)).toEqual(['20261209_12', '20261209_15']);
  });

  it('compares quarter-hour steps against hour-only frames by absolute time', () => {
    const items = [step('20261209_1155', 9), step('20261209_1215', 11)];

    const result = forecastWindow.clampToModelWindow(items, ['20261209_12', '20261209_13']);

    // 11:55 is before the first frame, 12:15 lies inside the window.
    expect(result.map((item) => item.fullKey)).toEqual(['20261209_1215']);
  });

  it('falls back to the full series when the window would empty the table', () => {
    const items = [step('20261209_06', 5)];

    expect(forecastWindow.clampToModelWindow(items, ['20261209_12', '20261209_15'])).toBe(items);
  });

  it('keeps steps it cannot parse instead of hiding them', () => {
    const items = [{ hour: '?', wind: 7, gust: 9, direction: 180, fullKey: 'kaputt' }, step('20261209_12', 10)];

    const result = forecastWindow.clampToModelWindow(items, ['20261209_12', '20261209_15']);

    expect(result).toHaveLength(2);
  });

  it('returns the input when the window itself is unparsable', () => {
    const items = [step('20261209_12', 10)];

    expect(forecastWindow.clampToModelWindow(items, ['kaputt', 'auch-kaputt'])).toBe(items);
  });
});
