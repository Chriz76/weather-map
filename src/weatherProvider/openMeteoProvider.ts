import { fetchIndexData } from './indexData';
import { readForecast } from './openMeteo';
import type { PointRequestConfig, ProviderConfig } from '../config';
import type { IndexData, LatLng, PointForecast, Provider } from '../types';

/**
 * Shared provider for every model whose point forecast comes from Open-Meteo.
 *
 * The models differ only in the request they need (endpoint, `models` parameter, container of the
 * wind series and window), so that part is data in `config.providers[id].point` rather than a
 * module of its own. Everything that must not vary per model - units, time format, cell selection,
 * payload reading - stays here.
 *
 * Import as an object literal (singleton): `openMeteoProvider.fetchForecast(latlng, config)`.
 */

/** Evaluated once per page load: a per-call timestamp would defeat the HTTP cache. */
const CACHE_BUSTER = `cb=${Date.now()}`;

/** Series names of the requested wind fields, in request order. */
const WIND_FIELDS = 'wind_speed_10m,wind_gusts_10m,wind_direction_10m';

/**
 * Weather series. Open-Meteo publishes `weather_code` and `is_day` at hourly resolution only,
 * so a 15-minute wind container never carries them.
 */
const WEATHER_FIELDS = 'weather_code,is_day';

/**
 * Builds the forecast request of one model.
 *
 * The query is assembled as a list instead of via `URLSearchParams`, which percent-encodes the
 * commas inside `hourly`/`minutely_15` and turns the URL unreadable in devtools.
 * @param latlng Location to read the grid cell for.
 * @param point Point request block of the active provider.
 * @returns Absolute Open-Meteo URL including the per-page-load cache buster.
 */
function buildForecastUrl(latlng: LatLng, point: PointRequestConfig): string {
  const params: Array<[string, string]> = [
    ['latitude', String(latlng.lat)],
    ['longitude', String(latlng.lng)]
  ];

  if (point.windContainer === 'minutely_15') {
    params.push(['minutely_15', WIND_FIELDS], ['hourly', WEATHER_FIELDS]);
  } else {
    params.push(['hourly', `${WIND_FIELDS},${WEATHER_FIELDS}`]);
  }

  params.push(['models', point.model]);

  const { forecastHours, pastHours, forecastMinutely15, pastMinutely15, forecastDays, nativeResolution } = point.window;
  if (forecastMinutely15 !== undefined) params.push(['forecast_minutely_15', String(forecastMinutely15)]);
  if (pastMinutely15 !== undefined) params.push(['past_minutely_15', String(pastMinutely15)]);
  if (pastHours !== undefined) params.push(['past_hours', String(pastHours)]);
  if (forecastHours !== undefined) params.push(['forecast_hours', String(forecastHours)]);
  if (forecastDays !== undefined) params.push(['forecast_days', String(forecastDays)]);

  // Invariants: knots, UTC unix seconds, nearest cell (no interpolation across the model grid).
  params.push(['timeformat', 'unixtime'], ['wind_speed_unit', 'kn'], ['cell_selection', 'nearest']);

  if (nativeResolution === true) params.push(['temporal_resolution', 'native']);

  const query = params.map(([key, value]) => `${key}=${value}`).join('&');
  return `${point.endpoint}?${query}&${CACHE_BUSTER}`;
}

export const openMeteoProvider: Provider = {
  async fetchIndex(config: ProviderConfig): Promise<IndexData> {
    return fetchIndexData(config.baseUrl);
  },

  async fetchForecast(latlng: LatLng | null, config: ProviderConfig): Promise<PointForecast | null> {
    if (!latlng) return null;

    const res = await fetch(buildForecastUrl(latlng, config.point), { cache: 'no-cache' });
    if (!res.ok) throw new Error(`Open-Meteo request failed (${res.status})`);

    const forecast = readForecast(await res.json());
    if (!forecast) throw new Error('Open-Meteo payload invalid');
    return forecast;
  }
};

export default openMeteoProvider;
