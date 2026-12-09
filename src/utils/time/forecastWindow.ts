import * as timeUtils from './index';
import type { ForecastItem } from '../../types';

/**
 * Clamps a point forecast to the window a model run publishes.
 *
 * The point series comes from Open-Meteo and spans a window of its own, while the timeline, the
 * map overlay and the forecast table's column clicks all follow `availableTimestamps` of the run.
 * Steps outside that window would render columns that no frame can show, so they are dropped.
 *
 * Keys are compared as absolute time: the index mixes hour precision (`YYYYMMDD_HH`) with
 * quarter-hour precision (`YYYYMMDD_HHmm`), and a string comparison would sort `..._1215` behind
 * `..._12`. Only the range is trimmed, not the step density: a run that ends in hourly frames may
 * still be covered by quarter-hour steps, which the table then shows while its column click
 * resolves to the nearest frame of that hour.
 *
 * Import as a namespace, e.g. `forecastWindow.clampToModelWindow(...)`.
 * @param items Point series as delivered by the provider.
 * @param timestamps Timestamps the active run publishes, ascending.
 * @returns The trimmed series; the input unchanged when nothing has to be dropped.
 */
export function clampToModelWindow(items: ForecastItem[], timestamps: string[]): ForecastItem[] {
  const firstKey = timestamps[0];
  const lastKey = timestamps[timestamps.length - 1];
  if (!firstKey || !lastKey) return items;

  let windowStart: number;
  let windowEnd: number;
  try {
    windowStart = timeUtils.parseModelTimestamp(firstKey).getTime();
    windowEnd = timeUtils.parseModelTimestamp(lastKey).getTime();
  } catch {
    return items;
  }

  const inside = items.filter((item) => {
    try {
      const time = timeUtils.parseModelTimestamp(item.fullKey).getTime();
      return time >= windowStart && time <= windowEnd;
    } catch {
      // Unparsable keys stay: hiding a step is worse than showing it at the edge.
      return true;
    }
  });

  // An empty table would hide the whole forecast, so the untrimmed series is the safer fallback.
  return inside.length === 0 || inside.length === items.length ? items : inside;
}
