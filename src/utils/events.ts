/**
 * The app's event vocabulary.
 *
 * Every `model:*`, `ui:*` and `app:*` event name lives here once, so a typo becomes a compile
 * error instead of an event that silently never fires. `on`/`emit` additionally type the payload
 * for the request events, which removes the `as CustomEvent<…>` casts from the views.
 *
 * Import as a namespace or by name, e.g. `EVENTS.uiTimelineChange` / `on(model, name, handler)`.
 */

/** Event names, grouped by emitter. */
export const EVENTS = {
  // Model notifications (payload-free by convention: views read the model).
  modelProviderChanged: 'model:provider-changed',
  modelTimestampsUpdated: 'model:timestamps-updated',
  modelTimestampIndexUpdated: 'model:timestamp-index-updated',
  modelForecastDataUpdated: 'model:forecast-data-updated',
  modelWindspeedUpdated: 'model:windspeed-updated',
  modelLocationUpdated: 'model:location-updated',
  modelMetadataUpdated: 'model:model-metadata-updated',
  modelLastIndexSyncUpdated: 'model:last-index-sync-updated',
  modelLoadErrorChanged: 'model:load-error-changed',
  modelIndexLoadErrorChanged: 'model:index-load-error-changed',
  modelOverlayLoadErrorChanged: 'model:overlay-load-error-changed',
  modelPointDataLoadErrorChanged: 'model:point-data-load-error-changed',
  modelApiMismatchErrorChanged: 'model:api-mismatch-error-changed',
  modelStartupErrorChanged: 'model:startup-error-changed',
  modelAllStationsUpdated: 'model:all-stations-updated',
  modelVisibleStationsUpdated: 'model:visible-stations-updated',
  modelSpecialDataUpdated: 'model:special-data-updated',
  modelLongRangeChanged: 'model:long-range-changed',

  // UI notifications.
  uiTimelineChange: 'ui:timeline-change',
  uiModelInfoClicked: 'ui:model-info-clicked',
  uiWindToggleClicked: 'ui:wind-toggle-clicked',
  uiLogoProviderClicked: 'ui:logo-provider-clicked',
  uiShareRequest: 'ui:share-request',
  uiLongRangeRequest: 'ui:long-range-request',
  uiLongRangeClose: 'ui:long-range-close',
  uiLongRangeModelChange: 'ui:long-range-model-change',
  uiLongRangeModeChange: 'ui:long-range-mode-change',
  uiNotificationRetry: 'ui:notification-retry',
  uiToastChanged: 'ui:toast-changed',
  uiLoadingChanged: 'ui:loading-changed',
  uiLocatingChanged: 'ui:locating-changed',
  uiOverlayUrlUpdated: 'ui:overlay-url-updated',
  uiWindMeasurementsVisibilityChanged: 'ui:wind-measurements-visibility-changed',

  // Application requests.
  appProviderSwitchRequest: 'app:provider-switch-request',
  appStartupRetry: 'app:startup-retry',
  appReloadRequested: 'app:reload-requested'
} as const;

/** Every event name the app uses. */
export type AppEventName = (typeof EVENTS)[keyof typeof EVENTS];

/**
 * Events that carry a payload.
 *
 * Model events are deliberately absent: the MVC rule keeps their payload empty and lets the
 * views read the model.
 */
type EventDetailMap = {
  [EVENTS.uiTimelineChange]: { index: number };
  [EVENTS.uiWindToggleClicked]: { show: boolean };
  [EVENTS.uiLogoProviderClicked]: { providerId: string };
  [EVENTS.uiLongRangeModelChange]: { modelId: string };
  [EVENTS.uiLongRangeModeChange]: { mode: 'compact' | 'full' };
  [EVENTS.appProviderSwitchRequest]: { providerId: string };
};

/** Names of the events that carry a payload. */
type DetailEventName = keyof EventDetailMap;

/**
 * Minimal event source {@link on} needs.
 *
 * Models created by a factory expose add/removeEventListener but not necessarily
 * `dispatchEvent`, so the subscription helper must not require a full `EventTarget`.
 */
export type EventSource = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;

/**
 * Sends an event.
 *
 * The payload is typed (and required) for the request events and omitted for the notifications.
 * @param target Emitter, usually a model instance or `window`.
 * @param name Event name from {@link EVENTS}.
 * @param detail Payload of the request events.
 */
export function emit<K extends AppEventName>(
  target: EventTarget,
  name: K,
  ...detail: K extends DetailEventName ? [EventDetailMap[K]] : []
): void {
  if (detail.length === 0) {
    target.dispatchEvent(new CustomEvent(name));
    return;
  }
  target.dispatchEvent(new CustomEvent(name, { detail: detail[0] }));
}

/**
 * Subscribes to an event and returns the matching unsubscribe function.
 *
 * The handler receives the event's `detail` (typed for the request events, `undefined` for the
 * notifications), so call sites no longer need `as EventListener` or `as CustomEvent<…>` casts.
 * @param target Emitter, usually a model instance or `window`.
 * @param name Event name from {@link EVENTS}.
 * @param handler Called with the event payload when the event fires.
 * @returns Unsubscribe function, e.g. for a control's `onRemove`.
 */
export function on<K extends AppEventName>(
  target: EventSource,
  name: K,
  handler: (detail: K extends DetailEventName ? EventDetailMap[K] : undefined) => void
): () => void {
  const listener = (event: Event): void => {
    // Single documented cast: `Event` has no `detail`, `CustomEvent` does.
    const detail = (event as CustomEvent<unknown>).detail;
    (handler as (value: unknown) => void)(detail);
  };

  target.addEventListener(name, listener);
  return () => target.removeEventListener(name, listener);
}
