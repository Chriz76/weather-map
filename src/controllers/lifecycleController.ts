import { loadingSpinnerController } from './loadingSpinnerController';
import { toastController } from './toastController';
import { weatherProviderModel } from '../models/weatherProviderModel';
import { uiStateModel } from '../models/uiStateModel';
import { providers } from '../config';
import * as geoBounds from '../utils/geoBounds';
import { syncAppWithServerAction } from './actions';
import { ApiMismatchError, IndexLoadError, OverlayLoadError } from '../errors';
import { updateStationsOnMapAction } from './updateStationsOnMapAction';
import { updateSpecialDataOnMapAction } from './updateSpecialDataOnMapAction';
import { logger } from '../utils/logger';
import { storage } from '../utils/storage';
import type { Map as LeafletMap } from 'leaflet';

const POLL_INTERVAL_MS = 5 * 60 * 1000;

let isSyncing = false;
/**
 * Request that arrived while a sync was running, or null.
 *
 * A provider switch or a resume must not be lost: the running sync may still be fetching for the
 * previous provider, and its result is discarded in that case (`actions.syncAppWithServerAction`).
 * The queued parameters are repeated once the running sync is done.
 */
let pendingSync: { force: boolean; prevActiveTimestamp: string | null } | null = null;
let isInitialized = false;
let pollTimer: number | null = null;
let appMap: LeafletMap | null = null;

function startPolling() {
  if (pollTimer !== null) clearInterval(pollTimer);
  logger.info('⏰ Polling started.');
  pollTimer = window.setInterval(async () => {
    logger.debug('⏰ Regular background poll triggered.');
    await safeSyncApp();
    await updateStationsOnMap();
  }, POLL_INTERVAL_MS);
}

function stopPolling() {
  if (pollTimer !== null) {
    clearInterval(pollTimer);
    pollTimer = null;
    logger.info('🛑 Polling stopped (app hidden).');
  }
}

async function safeSyncApp(isInitial = false, forceArg = false, prevActiveTimestamp: string | null = null) {
  logger.debug(`diagnostic: safeSyncApp called (isInitial=${isInitial}) - isSyncing=${isSyncing}, isInitialized=${isInitialized}`);
  if (isSyncing) {
    pendingSync = { force: forceArg, prevActiveTimestamp };
    logger.debug('Sync queued: another sync process is already running.');
    return;
  }

  isSyncing = true;
  logger.info('🔄 App sync started...');

  const computedForce = !!(
    weatherProviderModel.indexLoadError ||
    weatherProviderModel.pointDataLoadError ||
    weatherProviderModel.overlayLoadError
  );
  const force = forceArg || computedForce;

  weatherProviderModel.setStartupError(null);
  weatherProviderModel.setIndexLoadError(null);
  weatherProviderModel.setPointDataLoadError(null);
  weatherProviderModel.setOverlayLoadError(null);

  try {
    await loadingSpinnerController.track(
      () => syncAppWithServerAction(!isInitial, force, prevActiveTimestamp),
      isInitial ? { modal: true } : undefined
    );
    isInitialized = true;
  } catch (error: unknown) {
    logger.error('Error during app sync:', error);
    const errMsg = error instanceof Error ? error.message : String(error);

    if (error instanceof ApiMismatchError) {
      const version = error.version || '';
      weatherProviderModel.setApiMismatchError(`A new App version is available (v${version}).\n\nPlease reload the page to use the application as usual.`);
    } else {
      if (error instanceof IndexLoadError) {
        weatherProviderModel.setIndexLoadError(error.detail ?? errMsg);
      } else if (error instanceof OverlayLoadError) {
        weatherProviderModel.setOverlayLoadError(error.detail ?? errMsg);
      }

      if (isInitial) {
        weatherProviderModel.setStartupError('Error during application synchronization: ' + errMsg);
      } else {
        toastController.showToast({
          message: 'Background sync failed: ' + errMsg
        }, 5000);
      }
    }
  }

  isSyncing = false;

  if (pendingSync) {
    const queued = pendingSync;
    pendingSync = null;
    logger.info('🔁 Running the queued sync.', queued);
    await safeSyncApp(false, queued.force, queued.prevActiveTimestamp);
  }
}

async function triggerSyncAndPoll(force = false, prevActiveTimestamp: string | null = null) {
  startPolling();
  await safeSyncApp(false, force, prevActiveTimestamp);
  await updateStationsOnMap();
}

async function handleAppVisibilitySync() {
  logger.debug(`📄 VisibilityState changed: ${document.visibilityState}`);
  if (document.visibilityState === 'visible') {
    if (!isInitialized && isSyncing) {
      logger.debug('Event ignored: an initial sync is already running.');
      return;
    }
    await triggerSyncAndPoll();
  } else {
    stopPolling();
  }
}

async function updateStationsOnMap() {
  try {
    await updateStationsOnMapAction();
  } catch (e: unknown) {
    logger.error('Error refreshing station wind values during visibility resume:', e);
  }

  try {
    await updateSpecialDataOnMapAction(appMap);
  } catch (e: unknown) {
    logger.error('Error refreshing special data badge during visibility resume:', e);
  }
}

function registerLifecycleListeners() {
  document.addEventListener('visibilitychange', () => handleAppVisibilitySync());
  window.addEventListener('pageshow', () => handleAppVisibilitySync());
  window.addEventListener('focus', () => handleAppVisibilitySync());

  window.addEventListener('online', () => {
    logger.info('📶 Network connection restored. Starting recovery sync...');
    triggerSyncAndPoll();
  });

  window.addEventListener('resume', () => {
    logger.info('📱 App process resumed from deep freeze.');
    triggerSyncAndPoll();
  });

  window.addEventListener('app:provider-switch-request', async (ev: Event) => {
    const custom = ev as CustomEvent<{ providerId?: string }>;
    const providerId = custom && custom.detail && typeof custom.detail.providerId === 'string' ? custom.detail.providerId : null;
    if (!providerId) return;

    if (weatherProviderModel.getActiveProviderId() === providerId) return;

    const prevTimestamp = weatherProviderModel.activeTimestamp;
    const switchedCfg = providers[providerId];

    // A selected point from the previous provider's area cannot be resolved by the new provider:
    // the point request fails and the user would see a load error while the map switches. Drop
    // such a selection up front so its popup closes before the fly-by; a point that lies inside
    // the new area is kept and simply refreshed by the sync below.
    const selectedPoint = weatherProviderModel.lastClickedLatLng;
    if (switchedCfg && selectedPoint && !geoBounds.isWithinBounds(switchedCfg.modelBounds, selectedPoint)) {
      logger.debug('Provider switch dropped a selected point outside the new model area', {
        providerId,
        point: selectedPoint
      });
      weatherProviderModel.removePointData();
    }

    weatherProviderModel.setActiveProvider(providerId);

    // The model areas do not overlap (Europe vs. CONUS), so a view left in the previous
    // provider's area would show an empty map. Move to the new provider's default view, but only
    // when the current centre is outside its coverage - an intentional position is kept.
    if (appMap && switchedCfg && !geoBounds.isWithinBounds(switchedCfg.modelBounds, appMap.getCenter())) {
      const target = switchedCfg.defaultView;

      logger.debug('Provider switch moved the map into the provider area', {
        providerId,
        center: appMap.getCenter(),
        target
      });

      // Fly across the map instead of jumping, so the user can follow the transition between
      // the two non-overlapping model areas. Users who disabled motion get an instant jump.
      const prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

      if (prefersReducedMotion) {
        appMap.setView([target.lat, target.lng], target.zoom);
      } else {
        // Keep the animation brisk: the distance grows fast across continents, so cap the
        // duration tightly instead of letting large jumps drag on.
        const distanceDeg = appMap.getCenter().distanceTo([target.lat, target.lng]) / 111_320;
        const duration = Math.min(0.9, Math.max(0.45, 0.35 + distanceDeg / 150));

        appMap.flyTo([target.lat, target.lng], target.zoom, {
          duration,
          easeLinearity: 0.25,
          animate: true
        });
      }
    }

    // The raster overlay was fetched for the provider that was active before: drop it, so a
    // provider that renders its own tile pyramid cannot leave the previous provider's image on
    // the map. The sync below fetches a new image only when the new provider needs one.
    uiStateModel.setActiveOverlayUrl(null);
    try { storage.saveActiveProvider(providerId); } catch (e) { logger.debug('Failed to persist active provider', e); }

    await triggerSyncAndPoll(true, prevTimestamp);

    try {
      logger.debug('Provider switch debug:', {
        prevTimestamp,
        newActiveTimestamp: weatherProviderModel.activeTimestamp,
        activeIndex: weatherProviderModel.activeTimestampIndex,
        availableCount: weatherProviderModel.availableTimestamps.length
      });
    } catch (e) {
      /* ignore */
    }
  });

  window.addEventListener('ui:notification-retry', async () => {
    logger.debug('Retry requested.');
    try {
      await safeSyncApp();
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      toastController.showToast({ message: 'Retry failed: ' + errMsg }, 5000);
    }
  });
}

export async function retryStartupSync(): Promise<void> {
  logger.info('Startup retry requested.');
  await safeSyncApp(true);
}

export async function initLifecycleController(map: LeafletMap): Promise<void> {
  logger.info('🚀 LifecycleController loaded (cold start)');
  appMap = map;
  await safeSyncApp(true);
  registerLifecycleListeners();
  startPolling();
  await updateStationsOnMap();
}
