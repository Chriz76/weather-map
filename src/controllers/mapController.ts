import { weatherProviderModel } from '../models/weatherProviderModel';
import { uiStateModel } from '../models/uiStateModel';
import { storage } from '../utils/storage';
import { formatMinutesAgo } from '../utils/time';
import { formatStationToast } from '../utils/stationToastFormatter';
import { toastController } from './toastController';
import { loadWeatherDataForLocationAction } from './actions';
import { stationView } from '../views/stationView';
import { updateStationsOnMapAction } from './updateStationsOnMapAction';
import { updateSpecialDataOnMapAction } from './updateSpecialDataOnMapAction';
import { logger } from '../utils/logger';
import { EVENTS, emit, on } from '../utils/events';
import { shareCurrentLocation } from '../utils/share';
import type { Map as LeafletMap, LatLngExpression, LeafletMouseEvent, LocationEvent, ErrorEvent } from 'leaflet';
import type { ProviderConfig } from '../config';
import type { Station } from '../types';

let stationViewHandle: ReturnType<typeof stationView.init> | null = null;
/** Map the controller was initialised with; needed by the provider fly-by. */
let controllerMap: LeafletMap | null = null;

/**
 * Moves the map into the default view of a provider.
 *
 * Flies across the map instead of jumping, so the user can follow the transition between two
 * non-overlapping model areas. A user who disabled motion gets an instant jump.
 * @param cfg Provider whose default view should be shown.
 */
export function flyToProviderView(cfg: ProviderConfig): void {
  const map = controllerMap;
  if (!map) return;

  const target = cfg.defaultView;
  logger.debug('Moving the map into the provider area', { center: map.getCenter(), target });

  const prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  if (prefersReducedMotion) {
    map.setView([target.lat, target.lng], target.zoom);
    return;
  }

  // Keep the animation brisk: the distance grows fast across continents, so cap the duration
  // tightly instead of letting large jumps drag on.
  const distanceDeg = map.getCenter().distanceTo([target.lat, target.lng]) / 111_320;
  const duration = Math.min(0.9, Math.max(0.45, 0.35 + distanceDeg / 150));

  map.flyTo([target.lat, target.lng], target.zoom, { duration, easeLinearity: 0.25, animate: true });
}

export async function initMapController(map: LeafletMap): Promise<void> {
  controllerMap = map;
  let lastClusterClickToken: number | null = null;

  uiStateModel.setShowWindMeasurements(storage.getWindMeasurements(uiStateModel.showWindMeasurements));

  try {
    await updateStationsOnMapAction(map.getBounds());
  } catch (e: unknown) {
    logger.error('Error during initial stations update:', e);
  }

  try {
    await updateSpecialDataOnMapAction(map);
  } catch (e: unknown) {
    logger.error('Error during initial special data update:', e);
  }

  async function triggerLoadAtLatLng(latlng: LatLngExpression) {
    const currentClickToken = Date.now();
    lastClusterClickToken = currentClickToken;

    const toLatLngObj = (v: LatLngExpression): { lat: number; lng: number } => {
      if (Array.isArray(v)) return { lat: Number(v[0]), lng: Number(v[1]) };
      const obj = v as { lat?: number; lng?: number } | null;
      if (obj && typeof obj.lat === 'number' && typeof obj.lng === 'number') return { lat: obj.lat, lng: obj.lng };
      return { lat: 0, lng: 0 };
    };

    try {
      await loadWeatherDataForLocationAction(toLatLngObj(latlng));
    } catch (error: unknown) {
      const errMsg = error instanceof Error ? error.message : String(error);
      toastController.showToast({ message: 'Error loading location data: ' + errMsg }, 5000);
    }

    if (lastClusterClickToken !== currentClickToken) return;
  }

  async function handleMapClick(e: LeafletMouseEvent) {
    await triggerLoadAtLatLng(e.latlng);
  }

  async function handleLocationFound(e: LocationEvent) {
    const currentClickToken = Date.now();
    lastClusterClickToken = currentClickToken;

    map.setView(e.latlng, 10, { animate: true });

    try {
      await triggerLoadAtLatLng(e.latlng);
    } finally {
      uiStateModel.setIsLocating(false);
    }
  }

  function handleLocationError(e: ErrorEvent) {
    // Leaflet's `ErrorEvent` already exposes `message` as a string.
    const message = e.message || String(e);
    toastController.showToast({ message: 'Error processing GPS location: ' + message }, 5000);
    uiStateModel.setIsLocating(false);
  }

  function handlePopupClose() {
    lastClusterClickToken = null;
    weatherProviderModel.removePointData();
  }

  function handleMapContainerClick(e: Event) {
    const target = e.target as HTMLElement | null;

    // Prototype entry point of the long-range screen; the screen itself is not wired up yet.
    const outlookButton = target?.closest('.marker-popup__outlook-button') as HTMLElement | null;
    if (outlookButton) {
      e.preventDefault();
      e.stopPropagation();
      emit(window, EVENTS.uiLongRangeRequest);
      return;
    }

    const shareButton = target?.closest('.marker-popup__share-button') as HTMLElement | null;
    if (!shareButton) return;

    e.preventDefault();
    e.stopPropagation();
    emit(window, EVENTS.uiShareRequest);
  }

  async function handleMoveEnd() {
    try {
      await updateStationsOnMapAction(map.getBounds());
    } catch (e: unknown) {
      logger.error('Error updating stations on moveend:', e);
    }

    try {
      await updateSpecialDataOnMapAction(map);
    } catch (e: unknown) {
      logger.error('Error updating special data on moveend:', e);
    }

    const center = map.getCenter();
    storage.saveMapState({
      lat: center.lat,
      lng: center.lng,
      zoom: map.getZoom(),
    });
  }

  map.on('click', handleMapClick);
  map.on('locationfound', handleLocationFound);
  map.on('locationerror', handleLocationError);
  map.on('popupclose', handlePopupClose);
  map.on('moveend', handleMoveEnd);
  map.getContainer().addEventListener('click', handleMapContainerClick);

  on(uiStateModel, EVENTS.uiWindMeasurementsVisibilityChanged, async () => {
    storage.saveWindMeasurements(uiStateModel.showWindMeasurements);

    if (uiStateModel.showWindMeasurements) {
      try {
        await updateStationsOnMapAction(map.getBounds());
      } catch (e: unknown) {
        logger.error('Error updating stations after visibility change:', e);
      }

      try {
        await updateSpecialDataOnMapAction(map);
      } catch (e: unknown) {
        logger.error('Error updating special data after visibility change:', e);
      }
    }
  });

  on(window, EVENTS.uiShareRequest, async () => {
    try {
      await shareCurrentLocation(map);
    } catch (error: unknown) {
      logger.error('Error while sharing current location:', error);
    }
  });

  stationViewHandle = stationView.init(map, {
    onMarkerClick: async (station: Station) => {
      toastController.showToast({ message: formatStationToast(station) }, 5000);
    },
  });
}
