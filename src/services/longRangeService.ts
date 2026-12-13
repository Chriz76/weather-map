import { LONG_RANGE_ENDPOINT } from '../config/longRangeModels';
import type { LongRangeModel } from '../config/longRangeModels';
import type { PointRequestConfig } from '../config';
import type { LatLng, PointForecast } from '../types';
import { fetchForecast } from './openMeteoRequest';

/**
 * Long-range point forecast service.
 *
 * All models share the generic Open-Meteo endpoint and the hourly container, so the request is a
 * pure function of the catalogue entry. Reading the payload stays in `openMeteoReader`, which the
 * map providers use as well.
 *
 * Import as a namespace: `longRangeService.fetchLongRangeForecast(...)`.
 */

/**
 * Builds the Open-Meteo request of one catalogue entry.
 * @param model Long-range model entry.
 * @returns Request config for the shared request module.
 */
export function buildLongRangePointRequest(model: LongRangeModel): PointRequestConfig {
  return {
    endpoint: LONG_RANGE_ENDPOINT,
    model: model.model,
    windContainer: 'hourly',
    window: { forecastHours: model.horizonHours }
  };
}

/**
 * Loads the long-range series of one model at one point.
 * @param latlng Selected map coordinate.
 * @param model Long-range model entry.
 * @returns Forecast series plus the resolved grid cell.
 * @throws When the request fails or the payload carries no wind series.
 */
export async function fetchLongRangeForecast(
  latlng: LatLng,
  model: LongRangeModel
): Promise<PointForecast> {
  const forecast = await fetchForecast(latlng, buildLongRangePointRequest(model));
  if (!forecast) throw new Error(`No long-range forecast for ${model.label}`);
  return forecast;
}
