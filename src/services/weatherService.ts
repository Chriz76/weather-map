import { fetchIndexData } from './indexService';
import { fetchForecast as fetchOpenMeteoForecast } from './openMeteoRequest';
import { weatherProviderModel } from '../models/weatherProviderModel';
import { providers as providerConfig } from '../config';
import type { ProviderConfig } from '../config';
import type { LatLng, IndexData, PointForecast } from '../types';

/**
 * Data access facade of the active model.
 *
 * Every model is one `config.providers` entry, so this module only resolves the active entry and
 * hands it to the module that owns the request. There is no per-provider implementation table:
 * a model added to the registry needs no entry here.
 */

/**
 * Evaluated once per page load on purpose, exactly like the PMTiles cache in
 * `windArrowService`. A per-call `Date.now()` would bypass the HTTP cache on
 * every request; a constant keeps repeated requests cacheable.
 */
const CACHE_BUSTER = `cb=${Date.now()}`;

/**
 * Model generation tag, mirroring `windArrowService`. Keeps the image URL
 * stable while the model run is unchanged, so the image is only refetched when
 * a new model run (or a new timestamp) actually exists.
 */
function getGeneratedTag(): string {
  try {
    const gen = weatherProviderModel.modelGeneratedAt;
    return encodeURIComponent(gen ?? String(Date.now()));
  } catch {
    return String(Date.now());
  }
}

/**
 * Config of the currently active model.
 *
 * The model only ever exposes registered ids; throwing keeps a broken registration visible
 * instead of asserting the lookup away.
 * @returns Config entry of the active provider.
 */
function requireActiveConfig(): ProviderConfig {
  const activeId = weatherProviderModel.getActiveProviderId();
  const config = providerConfig[activeId];
  if (!config) throw new Error(`No provider registered for the active model: ${activeId}`);
  return config;
}

export const weatherService = {
  async fetchIndex(): Promise<IndexData> {
    return await fetchIndexData(requireActiveConfig().baseUrl);
  },

  async fetchForecast(latlng: LatLng | null): Promise<PointForecast | null> {
    return await fetchOpenMeteoForecast(latlng, requireActiveConfig().point);
  },

  async fetchWeatherImageBlob(timestamp: string): Promise<Blob> {
    const config = requireActiveConfig();
    const imageUrl = `${config.baseUrl}${timestamp}Z.webp?g=${getGeneratedTag()}&${CACHE_BUSTER}`;

    const response = await fetch(imageUrl, { cache: 'no-cache' });
    if (!response.ok) throw new Error('Image could not be loaded');
    return await response.blob();
  }
};

export default weatherService;
