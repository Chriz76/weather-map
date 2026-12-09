import { loadingSpinnerController } from './loadingSpinnerController';
import { toastController } from './toastController';
import { weatherProviderModel } from '../models/weatherProviderModel';
import { uiStateModel } from '../models/uiStateModel';
import { retryStartupSync } from './lifecycleController';
import { updateOverlayForTimestampAction } from './actions';
import { formatToDateTime, formatModelTimestampToDateTime } from '../utils/time';
import { EVENTS, emit, on } from '../utils/events';
import { logger } from '../utils/logger';

const SLIDER_DEBOUNCE_MS = 50;

let timelineDebounceTimer: number | null = null;
let lastTimelineTimestampToken: string | null = null;

function handleTimelineChange(detail: { index: number } | undefined) {
  const idx = typeof detail?.index === 'number' ? detail.index : null;
  if (idx === null) return;

  weatherProviderModel.setActiveTimestampIndex(idx);

  if (timelineDebounceTimer !== null) {
    window.clearTimeout(timelineDebounceTimer);
  }

  timelineDebounceTimer = window.setTimeout(async () => {
    const targetTimestamp = weatherProviderModel.activeTimestamp;
    if (!targetTimestamp) return;

    lastTimelineTimestampToken = targetTimestamp;

    try {
      await loadingSpinnerController.track(async () => {
        await updateOverlayForTimestampAction(targetTimestamp);
      });
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      logger.error('❌ Overlay fetch failed during timeline change:', errMsg);
      weatherProviderModel.setOverlayLoadError(errMsg);
    }
  }, SLIDER_DEBOUNCE_MS);
}

function handleModelInfoClicked() {
  const runStr = weatherProviderModel.modelCurrentHour ? formatModelTimestampToDateTime(weatherProviderModel.modelCurrentHour) : '—';
  const syncStr = weatherProviderModel.lastIndexSync ? formatToDateTime(weatherProviderModel.lastIndexSync) : '—';

  const message = `Model run:\n${runStr}\n\nSync:\n${syncStr}`;

  toastController.showToast({ message }, 5000);
}

function handleAppReload() {
  logger.info('App reload requested via window event.');
  window.location.reload();
}

export function initUiController(): void {
  on(window, EVENTS.uiTimelineChange, handleTimelineChange);
  on(window, EVENTS.uiModelInfoClicked, handleModelInfoClicked);

  on(window, EVENTS.uiWindToggleClicked, (detail) => {
    if (typeof detail?.show !== 'boolean') return;
    uiStateModel.setShowWindMeasurements(detail.show);
  });

  on(window, EVENTS.uiLogoProviderClicked, (detail) => {
    if (typeof detail?.providerId !== 'string') return;
    emit(window, EVENTS.appProviderSwitchRequest, { providerId: detail.providerId });
  });

  on(window, EVENTS.appStartupRetry, retryStartupSync);
  on(window, EVENTS.appReloadRequested, handleAppReload);
}
