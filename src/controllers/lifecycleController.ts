import { weatherProviderModel } from '../models/weatherProviderModel';
import { updateStationsOnMapAction } from './updateStationsOnMapAction';
import { updateSpecialDataOnMapAction } from './updateSpecialDataOnMapAction';
import { initProviderSwitchController } from './providerSwitchController';
import { toastController } from './toastController';
import * as syncController from './syncController';
import * as pollingController from './pollingController';
import { EVENTS, on } from '../utils/events';
import { logger } from '../utils/logger';
import type { Map as LeafletMap } from 'leaflet';

/** Map the controller was initialised with; the station and special-data refresh need it. */
let appMap: LeafletMap | null = null;

/**
 * Syncs and refreshes the map layers, and (re)starts the background poll.
 * @param force Ignore the "index unchanged" short circuit.
 * @param prevActiveTimestamp Frame to keep selected across the update.
 */
async function syncAndRefresh(force = false, prevActiveTimestamp: string | null = null): Promise<void> {
  pollingController.start(() => { void syncAndRefresh(); });
  await syncController.syncApp(false, force, prevActiveTimestamp);
  await updateStationsOnMap();
}

/** Handles a tab that becomes visible again. */
async function handleWake(): Promise<void> {
  if (!syncController.hasFinishedInitialSync() && syncController.isSyncRunning()) {
    logger.debug('Event ignored: an initial sync is already running.');
    return;
  }
  await syncAndRefresh();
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

function registerLifecycleListeners(): void {
  pollingController.registerWakeupListeners(
    () => { void handleWake(); },
    () => pollingController.stop(),
    () => { void syncAndRefresh(); }
  );

  on(window, EVENTS.uiNotificationRetry, async () => {
    logger.debug('Retry requested.');
    try {
      await syncController.syncApp();
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      toastController.showToast({ message: 'Retry failed: ' + errMsg }, 5000);
    }
  });
}

export async function retryStartupSync(): Promise<void> {
  logger.info('Startup retry requested.');
  await syncController.syncApp(true);
}

/**
 * Wires sync, polling and provider switching to a map.
 * @param map Map of the page.
 */
export async function initLifecycleController(map: LeafletMap): Promise<void> {
  logger.info('🚀 LifecycleController loaded (cold start)');
  appMap = map;
  await syncController.syncApp(true);
  initProviderSwitchController(map, (prevTimestamp) => syncAndRefresh(true, prevTimestamp));
  registerLifecycleListeners();
  pollingController.start(() => { void syncAndRefresh(); });
  await updateStationsOnMap();
}
