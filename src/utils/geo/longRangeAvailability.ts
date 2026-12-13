import { longRangeModels } from '../../config/longRangeModels';
import type { LongRangeModel } from '../../config/longRangeModels';
import type { LatLng } from '../../types';
import * as geoBounds from './geoBounds';

/**
 * Availability of the long-range catalogue for one point.
 *
 * Import as a namespace so call sites stay explicit, e.g.
 * `longRangeAvailability.availableLongRangeModels(point)`.
 */

/**
 * Returns the models that cover a point, shortest horizon first.
 *
 * Global models (no bounds) are always included; regional models only when the point lies inside
 * their area, because Open-Meteo answers outside a regional domain with empty series.
 * @param point Selected map coordinate.
 * @returns Sorted, possibly empty list.
 */
export function availableLongRangeModels(point: LatLng): LongRangeModel[] {
  return longRangeModels
    .filter((model) => model.bounds === null || geoBounds.isWithinBounds(model.bounds, point))
    .sort((a, b) => a.horizonHours - b.horizonHours);
}

/**
 * Picks the model the screen starts with.
 *
 * The longest member of the map provider's own family wins, so the outlook continues the model
 * chain the user came from (D2 -> ICON, AROME -> ARPEGE, US -> NBM). When the family is not
 * available at the point, the longest model overall is used.
 * @param providerId Active map provider id.
 * @param models Models available at the point, sorted by horizon.
 * @returns Default model, or null when the list is empty.
 */
export function defaultLongRangeModel(
  providerId: string,
  models: readonly LongRangeModel[]
): LongRangeModel | null {
  const family = models.filter((model) => model.families.includes(providerId));
  const source = family.length > 0 ? family : models;
  return source[source.length - 1] ?? null;
}
