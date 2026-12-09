import { openMeteoProvider } from '../weatherProvider/openMeteoProvider';
import { weatherProviderModel } from '../models/weatherProviderModel';
import { providers as providerConfig } from '../config';
import type { ProviderConfig } from '../config';
import type { Provider, LatLng, IndexData, PointForecast } from '../types';

/**
 * Point-forecast implementation per provider, derived from the config registry.
 *
 * A new model therefore needs no entry here. Every current provider takes its point forecast from
 * Open-Meteo; the request itself is data in `providerConfig[id].point`.
 */
const providers: Record<string, Provider> = Object.fromEntries(
  Object.keys(providerConfig).map((id) => [id, openMeteoProvider])
);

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
 * Provider implementation and config of the currently active model.
 *
 * Both come from the same registry, so a model added to `config.providers` needs no entry here.
 * The model only ever exposes registered ids; throwing keeps a broken registration visible
 * instead of asserting the lookup away.
 * @returns Fetch implementation and config of the active provider.
 */
function requireActiveProvider(): { fetcher: Provider; config: ProviderConfig } {
  const activeId = weatherProviderModel.getActiveProviderId();
  const fetcher = providers[activeId];
  const config = providerConfig[activeId];
  if (!fetcher || !config) throw new Error(`No provider registered for the active model: ${activeId}`);
  return { fetcher, config };
}

export const weatherService = {
  async fetchIndex(): Promise<IndexData> {
    const { fetcher, config } = requireActiveProvider();
    return await fetcher.fetchIndex(config);
  },

  async fetchForecast(latlng: LatLng | null): Promise<PointForecast | null> {
    const { fetcher, config } = requireActiveProvider();
    return await fetcher.fetchForecast(latlng, config);
  },

  async fetchWeatherImageBlob(timestamp: string): Promise<Blob> {
    const { config } = requireActiveProvider();
    const imageUrl = `${config.baseUrl}${timestamp}Z.webp?g=${getGeneratedTag()}&${CACHE_BUSTER}`;

    const response = await fetch(imageUrl, { cache: 'no-cache' });
    if (!response.ok) throw new Error('Image could not be loaded');
    return await response.blob();
  }
};

export default weatherService;
