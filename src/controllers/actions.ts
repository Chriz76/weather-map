import { EXPECTED_API_VERSION, providers } from '../config';
import { weatherProviderModel } from '../models/weatherProviderModel';
import { uiStateModel } from '../models/uiStateModel';
import { weatherService } from '../services/weatherService';
import { ApiMismatchError, IndexLoadError, LocationLoadError, OverlayLoadError } from '../errors';
import { loadingSpinnerController } from './loadingSpinnerController';
import { toastController } from './toastController';
import { logger } from '../utils/logger';
import * as versionUtils from '../utils/version';
import type { IndexData, LatLng, PointForecast } from '../types';

let currentOverlayBlobUrl: string | null = null;

async function fetchWeatherOverlayUrl(timestamp: string | null): Promise<string | null> {
  if (!timestamp) return null;
  const imageBlob = await weatherService.fetchWeatherImageBlob(timestamp);
  if (currentOverlayBlobUrl) {
    URL.revokeObjectURL(currentOverlayBlobUrl);
  }
  currentOverlayBlobUrl = URL.createObjectURL(imageBlob);
  return currentOverlayBlobUrl;
}

export async function updateOverlayForTimestampAction(timestamp: string | null): Promise<void> {
  // Providers with a tile pyramid have no raster image to fetch: their overlay view loads the
  // tiles of the active timestamp itself, driven by `model:timestamp-index-updated`.
  if (providers[weatherProviderModel.getActiveProviderId()]?.windOverlay !== 'raster') return;

  if (!timestamp) return;

  try {
    const overlayUrl = await fetchWeatherOverlayUrl(timestamp);
    uiStateModel.setActiveOverlayUrl(overlayUrl);
  } catch (e: unknown) {
    const errMsg = e instanceof Error ? e.message : String(e);
    logger.error('❌ Error fetching overlay (first attempt):', errMsg);

    try {
      logger.info('🔁 Retrying overlay fetch immediately for', timestamp);
      const overlayUrl = await fetchWeatherOverlayUrl(timestamp);
      uiStateModel.setActiveOverlayUrl(overlayUrl);
    } catch (retryErr: unknown) {
      const retryMsg = retryErr instanceof Error ? retryErr.message : String(retryErr);
      logger.error('❌ Overlay retry failed:', retryMsg);
      throw new OverlayLoadError(retryMsg);
    }
  }
}

export async function loadWeatherDataForLocationAction(latlng: LatLng): Promise<void> {
  try {
    let forecast: PointForecast | null = null;
    await loadingSpinnerController.track(async () => {
      forecast = await weatherService.fetchForecast(latlng);
    });

    weatherProviderModel.setPointData(latlng, forecast);
  } catch (e: unknown) {
    const errMsg = e instanceof Error ? e.message : String(e);
    logger.error('🚨 Error processing location data:', errMsg);
    throw new LocationLoadError(errMsg);
  }
}

/**
 * Gates a sync on the API contract version published in `index.json`.
 *
 * Only a server that is *ahead* of this build blocks the app, because this frontend cannot render
 * data it does not know yet. A server that is behind (rollback, stale CDN copy) or a patch-only
 * bump (backend fix) is tolerated with a warning: blocking there would trap the user in a reload
 * loop that just reloads the same build. An unparsable version is treated as compatible, so a
 * server change can never lock the app out.
 * @param apiVersion `api_version` from the index, if the server publishes one.
 * @throws {ApiMismatchError} When the server version is newer than `EXPECTED_API_VERSION`.
 */
function assertApiVersionCompatible(apiVersion: string | undefined): void {
  if (!apiVersion) return;

  const significant = versionUtils.compare(apiVersion, EXPECTED_API_VERSION, versionUtils.PRECISION_MAJOR_MINOR);
  if (significant === null) {
    logger.warn('⚠️ [SYNC CHECK] Unparsable api_version, skipping the compatibility check:', {
      api_version: apiVersion,
      expected: EXPECTED_API_VERSION
    });
    return;
  }

  if (significant > 0) throw new ApiMismatchError(apiVersion);

  if (significant < 0) {
    logger.warn('⚠️ [SYNC CHECK] Server api_version is older than this build, continuing:', {
      api_version: apiVersion,
      expected: EXPECTED_API_VERSION
    });
    return;
  }

  if (versionUtils.compare(apiVersion, EXPECTED_API_VERSION) !== 0) {
    logger.warn('⚠️ [SYNC CHECK] Patch-level api_version difference, continuing:', {
      api_version: apiVersion,
      expected: EXPECTED_API_VERSION
    });
  }
}

/**
 * Retries an async operation up to `attempts` times.
 * Used per network step so that a retry does not re-execute unrelated work.
 * @param label Human-readable step name for logging.
 * @param fn Operation to execute.
 * @param attempts Maximum number of attempts (default: 2).
 */
async function withRetry<T>(label: string, fn: () => Promise<T>, attempts = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err;
      if (attempt < attempts) {
        logger.warn(`🔁 ${label} failed (attempt ${attempt}/${attempts}), retrying...`);
      }
    }
  }
  throw lastError;
}

export async function syncAppWithServerAction(background = true, force = false, prevActiveTimestamp: string | null = null): Promise<void> {
  // A sync spans several awaits (index fetch, point load, overlay fetch). The active provider can
  // change in between: the switch fires its own sync, but the `isSyncing` guard in the lifecycle
  // controller drops it while this one is still running. Every step therefore re-checks whether
  // the provider this run started for is still the active one - otherwise the slower sync applies
  // one model's index to another, which leaves the new provider without tile metadata and with an
  // empty wind overlay until the next reload.
  const providerId = weatherProviderModel.getActiveProviderId();
  const isStale = (): boolean => weatherProviderModel.getActiveProviderId() !== providerId;

  // Only the index fetch is retried as a step, so a retry does not re-run the
  // point load or the overlay fetch, nor emit the model metadata events twice.
  let indexData: IndexData;
  try {
    indexData = await withRetry('index fetch', () => weatherService.fetchIndex());
  } catch (fetchErr: unknown) {
    const fetchErrMsg = fetchErr instanceof Error ? fetchErr.message : String(fetchErr);
    throw new IndexLoadError(fetchErrMsg);
  }

  if (isStale()) {
    logger.info('🛑 [SYNC DISCARD] Provider changed while the index was loading; result dropped.', {
      startedFor: providerId,
      activeProvider: weatherProviderModel.getActiveProviderId()
    });
    return;
  }

  weatherProviderModel.setLastIndexSync(new Date());

  assertApiVersionCompatible(indexData.api_version);

  logger.info('📊 [SYNC NETWORK] Index loaded successfully:', {
    api_version: indexData?.api_version,
    generated_at: indexData?.generated_at,
    current_hour: indexData?.current_hour,
    timestamp_count: indexData?.available_timestamps?.length
  });

  logger.debug('🧠 [SYNC CHECK] Checking for new data:', {
    modelTimestamp: weatherProviderModel.modelGeneratedAt,
    serverTimestamp: indexData?.generated_at,
    willAbort: (weatherProviderModel.modelGeneratedAt === indexData?.generated_at && !!weatherProviderModel.modelGeneratedAt)
  });

  if (!force && weatherProviderModel.modelGeneratedAt === indexData.generated_at && weatherProviderModel.modelGeneratedAt) {
    logger.info('🛑 [SYNC ABORT] Sync silently canceled because generated times match.');
    return;
  }

  logger.info('🚀 [SYNC CONTINUE] Data is new! Continuing...');

  const latLng = weatherProviderModel.lastClickedLatLng;
  weatherProviderModel.setIndexMetadata(indexData, prevActiveTimestamp);

  // A failed point load is not fatal: after the retries are exhausted the
  // selection is dropped and the sync continues so the overlay of the active
  // provider is still refreshed. Otherwise a stale overlay of the previous
  // provider would remain visible after a provider switch.
  if (latLng) {
    try {
      await withRetry('point load', () => loadWeatherDataForLocationAction(latLng));
    } catch (locErr: unknown) {
      // Only drop the selection when the user did not click another point meanwhile.
      if (!isStale() && weatherProviderModel.lastClickedLatLng === latLng) {
        logger.warn('Selected point could not be loaded; dropping the selection.', locErr);
        weatherProviderModel.removePointData();
        toastController.showToast({ message: 'Selected location could not be loaded or is outside the model area.' }, 5000);
      }
    }
  }

  // The overlay is resolved for the active provider, so the index this run started with has to
  // still belong to it. A switch during the point load would otherwise draw the previous model's
  // image or skip the new one.
  if (isStale()) {
    logger.info('🛑 [SYNC DISCARD] Provider changed while the point was loading; overlay update skipped.', {
      startedFor: providerId,
      activeProvider: weatherProviderModel.getActiveProviderId()
    });
    return;
  }

  await updateOverlayForTimestampAction(weatherProviderModel.activeTimestamp);
}
