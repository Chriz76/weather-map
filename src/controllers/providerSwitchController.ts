import { providers } from '../config';
import { weatherProviderModel } from '../models/weatherProviderModel';
import { uiStateModel } from '../models/uiStateModel';
import * as geoBounds from '../utils/geo/geoBounds';
import * as mapController from './mapController';
import { EVENTS, on } from '../utils/events';
import { logger } from '../utils/logger';
import { storage } from '../utils/storage';
import type { Map as LeafletMap } from 'leaflet';

/**
 * Handles `app:provider-switch-request`: drop a selection the new model cannot serve, switch the
 * model, move the map into the new area, and leave the sync to the caller.
 *
 * The switch itself is synchronous; `afterSwitch` is awaited so the caller can run its own
 * sync-and-refresh step with the previous frame timestamp.
 */

/**
 * Registers the provider switch handler.
 * @param map Map that has to follow the active model.
 * @param afterSwitch Called after the switch with the frame that was active before it.
 */
export function initProviderSwitchController(
  map: LeafletMap,
  afterSwitch: (prevTimestamp: string | null) => Promise<void>
): void {
  on(window, EVENTS.appProviderSwitchRequest, async (detail) => {
    const providerId = typeof detail?.providerId === 'string' ? detail.providerId : null;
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
      logger.debug('Provider switch dropped a selected point outside the new model area', { providerId, point: selectedPoint });
      weatherProviderModel.removePointData();
    }

    weatherProviderModel.setActiveProvider(providerId);

    // The model areas do not overlap (Europe vs. CONUS), so a view left in the previous provider's
    // area would show an empty map. Move to the new provider's default view, but only when the
    // current centre is outside its coverage - an intentional position is kept.
    if (switchedCfg && !geoBounds.isWithinBounds(switchedCfg.modelBounds, map.getCenter())) {
      mapController.flyToProviderView(switchedCfg);
    }

    // The raster overlay was fetched for the provider that was active before: drop it, so a
    // provider that renders its own tile pyramid cannot leave the previous provider's image on
    // the map. The sync below fetches a new image only when the new provider needs one.
    uiStateModel.setActiveOverlayUrl(null);
    try {
      storage.saveActiveProvider(providerId);
    } catch (e) {
      logger.debug('Failed to persist active provider', e);
    }

    await afterSwitch(prevTimestamp);

    logger.debug('Provider switch debug:', {
      prevTimestamp,
      newActiveTimestamp: weatherProviderModel.activeTimestamp,
      activeIndex: weatherProviderModel.activeTimestampIndex,
      availableCount: weatherProviderModel.availableTimestamps.length
    });
  });
}
