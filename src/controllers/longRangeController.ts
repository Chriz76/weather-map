import { longRangeModel } from '../models/longRangeModel';
import { weatherProviderModel } from '../models/weatherProviderModel';
import { fetchLongRangeForecast } from '../services/longRangeService';
import {
  availableLongRangeModels,
  defaultLongRangeModel
} from '../utils/geo/longRangeAvailability';
import { EVENTS, on } from '../utils/events';
import { logger } from '../utils/logger';
import { storage } from '../utils/storage';
import { toastController } from './toastController';

/**
 * Long-range screen controller.
 *
 * Owns the load flow: opens the model with the catalogue available at the selected point, loads
 * the default model's series and reloads on a chip change. Views only read the model and emit
 * request events.
 */

/** Discards responses of a model the user has already left. */
let loadToken = 0;

/**
 * Loads one catalogue entry into the model.
 * @param modelId Id of the selected catalogue entry.
 */
async function loadSeries(modelId: string): Promise<void> {
  const point = longRangeModel.latLng;
  const entry = longRangeModel.models.find((model) => model.id === modelId);
  if (!point || !entry) return;

  const token = ++loadToken;
  longRangeModel.setLoading(modelId);

  try {
    const forecast = await fetchLongRangeForecast(point, entry);
    if (token !== loadToken) return;
    longRangeModel.setSeries(modelId, forecast.items);
  } catch (error: unknown) {
    if (token !== loadToken) return;
    const message = error instanceof Error ? error.message : String(error);
    logger.error('Long-range forecast failed:', message);
    longRangeModel.setError(modelId, message);
  }
}

/** Opens the screen for the point the map currently shows. */
function openLongRange(): void {
  const point = weatherProviderModel.lastClickedLatLng;
  if (!point) {
    toastController.showToast({ message: 'Select a point on the map first.' }, 4000);
    return;
  }

  const models = availableLongRangeModels(point);
  const defaultModel = defaultLongRangeModel(weatherProviderModel.getActiveProviderId(), models);
  longRangeModel.open({ lat: point.lat, lng: point.lng }, models, defaultModel?.id ?? null);

  if (defaultModel) void loadSeries(defaultModel.id);
}

/** Wires the long-range screen to the app's request events. */
export function initLongRangeController(): void {
  longRangeModel.setTableMode(storage.getLongRangeMode());

  on(window, EVENTS.uiLongRangeRequest, () => { openLongRange(); });
  on(window, EVENTS.uiLongRangeClose, () => { longRangeModel.close(); });
  on(window, EVENTS.uiLongRangeModelChange, (detail) => {
    if (typeof detail?.modelId !== 'string') return;
    longRangeModel.selectModel(detail.modelId);
    void loadSeries(detail.modelId);
  });
  on(window, EVENTS.uiLongRangeModeChange, (detail) => {
    if (detail?.mode !== 'compact' && detail?.mode !== 'full') return;
    longRangeModel.setTableMode(detail.mode);
    storage.saveLongRangeMode(detail.mode);
  });
}
