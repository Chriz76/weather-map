import { logger } from '../utils/logger';
import { SHARE_ICON_SVG } from './shareView';
import * as windDirection from '../utils/wind/windDirection';
import * as timeUtils from '../utils/time';
import { weatherProviderModel } from '../models/weatherProviderModel';
import type { ModelCell, WindData } from '../types';
import * as L from 'leaflet';
import type { Map as LeafletMap, Marker, LatLngExpression } from 'leaflet';
import type { CircleMarker } from 'leaflet';

/**
 * What the popup currently shows.
 *
 * The popup is rendered from this object only: reading the values back out of the DOM (as the
 * previous implementation did) made the view its own parser and needed four casts per update.
 */
type MarkerState = {
  latLng: { lat: number; lng: number } | null;
  speed: number | null;
  gust: number | null;
  direction: number | null;
  /** Centre of the model grid cell that produced the current values. */
  cell: ModelCell | null;
};

let activeSpotMarker: CircleMarker | Marker | null = null;

/**
 * Icon of the long-range outlook entry in the popup.
 *
 * Prototype: the entry point only emits `ui:long-range-request`; the long-range screen itself is
 * not part of the app yet (see `tools/long-range-forecast-mockup.html`).
 */
const OUTLOOK_ICON_SVG = `<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M1.5 12.5h13M2.5 10.5l3.5-4 3 2 5-6"/></svg>`;

const state: MarkerState = { latLng: null, speed: null, gust: null, direction: null, cell: null };

/**
 * Keeps the finite wind values of the model and drops everything the popup would print as `NaN`.
 * @param windData Wind values of the selected point, or null when none are loaded.
 * @returns The values to show.
 */
function toWindValues(windData: WindData | null | undefined): Pick<MarkerState, 'speed' | 'gust' | 'direction'> {
  const finite = (value: number | null | undefined): number | null =>
    typeof value === 'number' && Number.isFinite(value) ? value : null;

  return {
    speed: finite(windData?.speed),
    gust: finite(windData?.gust),
    direction: finite(windData?.direction)
  };
}

/**
 * Writes the clicked coordinate and the resolved model grid cell to the console.
 *
 * The popup no longer shows coordinates, so this is the only place they stay readable. It is
 * called once per click (not once per timeline step), and `debug` level keeps a normal console
 * clean - the values appear with `?debug=true`.
 * @param lat Latitude of the clicked point.
 * @param lng Longitude of the clicked point.
 * @param cell Grid cell centre, or null when the provider reports none.
 */
function logPointCoordinates(lat: number, lng: number, cell: ModelCell | null): void {
  const clicked = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
  // Two decimals: a model cell is about 2 km wide, more digits would fake a precision.
  const gridCell = cell ? `${cell.lat.toFixed(2)}, ${cell.lng.toFixed(2)}` : 'unknown';
  logger.debug('Point coordinates:', clicked, '| model cell:', gridCell);
}

function renderDirectionIcon(direction: number | null) {
  if (direction === null) return '<strong class="marker-popup__direction marker-popup__direction--unknown">?</strong>';
  return `<strong class="marker-popup__direction" style="--dir-deg:${windDirection.rotationDeg(direction)}deg">➤</strong>`;
}

/** Milliseconds per hour, for the model window of the outlook title. */
const MS_PER_HOUR = 60 * 60 * 1000;

/**
 * Horizon of the loaded model run in hours, e.g. `24` when the last published frame lies 24 h
 * after the run hour.
 *
 * `null` while the index is still loading or when the run hour is unknown, so label and title can
 * fall back to the plain wording.
 * @returns The horizon relative to the run hour, or null.
 */
function mapHorizonHours(): number | null {
  const timestamps = weatherProviderModel.availableTimestamps;
  const runHour = weatherProviderModel.modelCurrentHour;
  const lastTimestamp = timestamps[timestamps.length - 1];
  if (!lastTimestamp || runHour === null) return null;

  try {
    const lastMs = timeUtils.parseModelTimestamp(lastTimestamp).getTime();
    const runMs = timeUtils.parseModelTimestamp(runHour).getTime();
    const hours = Math.round((lastMs - runMs) / MS_PER_HOUR);
    return hours > 0 ? hours : null;
  } catch {
    return null;
  }
}

/**
 * Visible label of the outlook button: where the map ends, e.g. `24h+` ("and beyond").
 * @param hours Horizon of the map window, or null when unknown.
 */
function outlookLabel(hours: number | null): string {
  return hours === null ? 'Outlook' : `${hours}h+`;
}

/**
 * Tooltip of the outlook button: the same fact spelled out.
 * @param hours Horizon of the map window, or null when unknown.
 */
function outlookTitle(hours: number | null): string {
  return hours === null
    ? 'Long-range outlook'
    : `Long-range outlook \u2013 the map ends at +${hours} h`;
}

/**
 * Builds the popup markup from the current state.
 * @returns HTML of the popup.
 */
function createPopupHtml(): string {
  const speedText = state.speed === null ? '?' : state.speed.toFixed(1);
  const gustText = state.gust === null ? '?' : state.gust.toFixed(0);
  // Wind direction in degrees with a trailing degree symbol, e.g. "184°"
  const directionDegrees = state.direction === null ? '?' : `${Math.round(((state.direction % 360) + 360) % 360)}°`;
  const horizonHours = mapHorizonHours();
  const outlookText = outlookLabel(horizonHours);
  const outlookTooltip = outlookTitle(horizonHours);

  return `
        <div class="marker-popup">
            <div class="marker-popup__wind-line">
                ${renderDirectionIcon(state.direction)}
                <div class="marker-popup__value-container">
                    <div class="marker-popup__value-box">
                        <strong class="marker-popup__value">${speedText}</strong>
                        <span class="marker-popup__unit">kts</span>
                    </div>
                    <div class="marker-popup__gusts-row">
                        ${directionDegrees} max <strong class="marker-popup__gust-value">${gustText}</strong>
                    </div>
                </div>
            </div>
            <div class="marker-popup__actions">
                <button type="button" class="marker-popup__share-button" aria-label="Share current location">
                    ${SHARE_ICON_SVG}
                    <span>Share</span>
                </button>
                <span class="marker-popup__separator" aria-hidden="true">|</span>
                <button type="button" class="marker-popup__outlook-button" aria-label="Open the long-range outlook" title="${outlookTooltip}">
                    ${OUTLOOK_ICON_SVG}
                    <span>${outlookText}</span>
                </button>
            </div>
        </div>
    `;
}

/**
 * Draws the marker and its popup from the current state.
 *
 * Called by both update functions, so a wind update and a location update cannot diverge: the
 * marker is created on the first call and updated in place afterwards.
 * @param map Map the marker belongs to.
 */
function render(map: LeafletMap): void {
  const position: LatLngExpression = [state.latLng?.lat ?? 0, state.latLng?.lng ?? 0];
  const popupContent = createPopupHtml();

  if (!activeSpotMarker) {
    activeSpotMarker = L.circleMarker(position, {
      className: 'weather-map-marker',
      radius: 6,
      color: '#ffffff',
      fillColor: '#0077a4',
      fillOpacity: 1,
      weight: 2,
      pane: 'topPopupPane'
    }).addTo(map);

    // Ensure popup is kept in view and avoid UI controls overlapping it.
    activeSpotMarker.bindPopup(popupContent, {
      pane: 'topPopupPane',
      offset: [0, -10],
      keepInView: true,
      // give extra padding so popups near the bottom/right don't overlap controls
      autoPanPadding: [50, 120]
    }).openPopup();
    return;
  }

  activeSpotMarker.setLatLng(position);
  activeSpotMarker.setPopupContent(popupContent);

  const popup = activeSpotMarker.getPopup();
  if (popup && popup.isOpen()) {
    popup.setLatLng(position);
  }
}

export function updateMapMarkerWindspeed(map: LeafletMap, windData: WindData | null | undefined, cell?: ModelCell | null): void {
  try {
    if (cell !== undefined) state.cell = cell;
    Object.assign(state, toWindValues(windData));
    render(map);
  } catch (markerError: unknown) {
    const errorMessage = markerError instanceof Error ? markerError.message : String(markerError);
    logger.error('❌ Error updating map marker windspeed:', errorMessage);
  }
}

export function updateMapMarkerLocation(map: LeafletMap, lat: number, lng: number, cell?: ModelCell | null): void {
  try {
    if (cell !== undefined) state.cell = cell;
    state.latLng = { lat, lng };
    logPointCoordinates(lat, lng, state.cell);
    render(map);
  } catch (markerError: unknown) {
    const errorMessage = markerError instanceof Error ? markerError.message : String(markerError);
    logger.error('❌ Error moving map marker location:', errorMessage);
  }
}

export function clearMarker(map: LeafletMap): void {
  if (!activeSpotMarker) return;

  // `Marker` and `CircleMarker` both extend `Layer`, so no cast is required.
  map.removeLayer(activeSpotMarker);
  activeSpotMarker = null;
  state.cell = null;
  state.latLng = null;
}
