import { weatherProviderModel } from '../models/weatherProviderModel';
import { loadingSpinnerController } from './loadingSpinnerController';
import { toastController } from './toastController';
import { syncAppWithServerAction } from './actions';
import { ApiMismatchError, IndexLoadError, OverlayLoadError } from '../errors';
import { logger } from '../utils/logger';

/**
 * Runs one app sync at a time and queues the next request.
 *
 * Import as a namespace, e.g. `syncController.syncApp(true)`. Everything that decides *when* a
 * sync happens (polling, wake-up events, provider switches) lives in the callers.
 */

/** Request that arrived while a sync was running, or null. */
let pendingSync: { force: boolean; prevActiveTimestamp: string | null } | null = null;

let isSyncing = false;
let isInitialized = false;

/**
 * Whether a sync is running right now.
 * @returns `true` while {@link syncApp} is awaiting.
 */
export function isSyncRunning(): boolean {
  return isSyncing;
}

/**
 * Whether the first sync of this page load has completed.
 * @returns `true` after the startup sync succeeded once.
 */
export function hasFinishedInitialSync(): boolean {
  return isInitialized;
}

/**
 * Synchronises index, point data and overlay of the active provider.
 *
 * A request that arrives while a sync runs is queued and repeated once it is done: the running
 * sync may still be fetching for the previous provider, and its result is discarded in that case
 * (`actions.syncAppWithServerAction`).
 * @param isInitial Marks the startup sync, which shows the modal loader and reports failures as a
 * startup error instead of a toast.
 * @param force Ignore the "index unchanged" short circuit.
 * @param prevActiveTimestamp Frame to keep selected across the update.
 */
export async function syncApp(isInitial = false, force = false, prevActiveTimestamp: string | null = null): Promise<void> {
  logger.debug(`diagnostic: syncApp called (isInitial=${isInitial}) - isSyncing=${isSyncing}, isInitialized=${isInitialized}`);
  if (isSyncing) {
    pendingSync = { force, prevActiveTimestamp };
    logger.debug('Sync queued: another sync process is already running.');
    return;
  }

  isSyncing = true;
  logger.info('🔄 App sync started...');

  const computedForce = !!(weatherProviderModel.indexLoadError || weatherProviderModel.pointDataLoadError || weatherProviderModel.overlayLoadError);
  const effectiveForce = force || computedForce;

  weatherProviderModel.setStartupError(null);
  weatherProviderModel.setIndexLoadError(null);
  weatherProviderModel.setPointDataLoadError(null);
  weatherProviderModel.setOverlayLoadError(null);

  try {
    await loadingSpinnerController.track(
      () => syncAppWithServerAction(effectiveForce, prevActiveTimestamp),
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
        toastController.showToast({ message: 'Background sync failed: ' + errMsg }, 5000);
      }
    }
  } finally {
    isSyncing = false;
  }

  if (pendingSync) {
    const queued = pendingSync;
    pendingSync = null;
    logger.info('🔁 Running the queued sync.', queued);
    await syncApp(false, queued.force, queued.prevActiveTimestamp);
  }
}
