import { commonDataModel } from '../models/commonDataModel';
import { uiStateModel } from '../models/uiStateModel';
import { fetchWindDataForStation } from '../services/measurementsService';
import * as stationsService from '../services/stationsService';
import { logger } from '../utils/logger';
import type { Station } from '../types';
import * as L from 'leaflet';
import type { LatLngBounds } from 'leaflet';

export async function updateStationsOnMapAction(bounds: LatLngBounds | null = null): Promise<void> {
  if (!uiStateModel.showWindMeasurements) {
    logger.debug('Station data not loaded: wind measurements are currently hidden.');
    return;
  }

  let allStations: Station[] = Array.isArray(commonDataModel.allStations) ? commonDataModel.allStations : [];

  if (allStations.length === 0 && bounds) {
    try {
      const stations = await stationsService.fetchStations();
      allStations = stations;
      commonDataModel.setAllStations(stations);
      logger.info('📍 Station data loaded (fallback):', stations.length);
    } catch (e: unknown) {
      logger.error('Error loading stations.json (fallback):', e);
    }
  }

  let topStations: Station[] = [];

  if (bounds && typeof bounds.contains === 'function' && typeof bounds.getCenter === 'function') {
    const stationsInView = allStations.filter((station) => {
      const lat = Number(station?.lat);
      const lon = Number(station?.lon);

      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        return false;
      }

        try {
        return bounds.contains(L.latLng(lat, lon));
      } catch (error) {
        logger.warn('Skipping station with invalid map bounds payload:', station.id, error);
        return false;
      }
    });

    const center = bounds.getCenter();
    if (center && typeof center.distanceTo === 'function') {
      stationsInView.sort((a, b) => {
        const apr = a.priority ?? 0;
        const bpr = b.priority ?? 0;
        const pr = apr - bpr;
        if (pr !== 0) return pr;

        const da = center.distanceTo(L.latLng(Number(a.lat), Number(a.lon)));
        const db = center.distanceTo(L.latLng(Number(b.lat), Number(b.lon)));
        return da - db;
      });
    }

    topStations = stationsInView.slice(0, 8);
  } else {
    const visible = Array.isArray(commonDataModel.visibleStations) ? commonDataModel.visibleStations : [];
    if (visible && visible.length) {
      topStations = visible.slice();
    } else {
      topStations = [];
    }
  }

    const fetched: Record<string, import('../types').WindData | null> = {};
    const fetchPromises = topStations.map(async (station) => {
      try {
        const stationIdRaw = station.id ?? station.station_id;
        const stationId = stationIdRaw ? String(stationIdRaw) : undefined;
        if (stationId) {
          const data = await fetchWindDataForStation(stationId);
          if (data && stationId) fetched[stationId] = data;
        }
      } catch (err: unknown) {
        logger.error('Error fetching wind for station', station.id, err);
      }
    });

  await Promise.all(fetchPromises);

  const stationsWithFinalData = topStations.map((station) => {
    const idRaw = station.id ?? station.station_id;
    let stationId: string | undefined;
    if (typeof idRaw === 'string') stationId = idRaw;
    else if (typeof idRaw === 'number') stationId = String(idRaw);

    return {
      ...station,
      windData: stationId ? (fetched[stationId] ?? null) : null
    } as Station;
  });

  commonDataModel.setVisibleStations(stationsWithFinalData);
}
