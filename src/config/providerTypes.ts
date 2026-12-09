import type * as Leaflet from 'leaflet';

/**
 * Shapes of a provider entry in the registry.
 *
 * Types only: the registry itself lives in `providers.ts`, the keys in `providerIds.ts`.
 */

/**
 * Point forecast request against an Open-Meteo endpoint.
 *
 * Pure data: `services/openMeteoRequest` composes the URL from it and keeps the invariants
 * (knots, UTC unix time, nearest cell) in one place, so a new Open-Meteo model is a config entry
 * instead of a request module.
 */
export type PointRequestConfig = {
  /** Open-Meteo endpoint, e.g. `https://api.open-meteo.com/v1/dwd-icon`. */
  endpoint: string;
  /** Open-Meteo `models` parameter, e.g. `dwd_icon_d2_ruc_native`. */
  model: string;
  /**
   * Container that carries the wind series.
   *
   * `hourly` puts wind and weather into one container. `minutely_15` keeps the 15-minute wind
   * series separate and reads the weather from the hourly container of the same payload.
   */
  windContainer: 'hourly' | 'minutely_15';
  /** Window parameters of the request; omitted keys are not sent. */
  window: {
    forecastHours?: number;
    pastHours?: number;
    forecastMinutely15?: number;
    pastMinutely15?: number;
    forecastDays?: number;
    /** Sends `temporal_resolution=native` (model steps instead of interpolated hours). */
    nativeResolution?: boolean;
  };
};

export type ProviderConfig = {
  baseUrl: string;
  /**
   * Geographic extent of the provider's model area.
   *
   * Read by every provider for navigation and selection: the first-visit fit, the validation of
   * a stored view, the move on a provider switch and the check that drops a selected point which
   * lies outside the new area. `raster` providers additionally use it as the edges of their
   * `<timestamp>Z.webp` image. `tiles` providers do NOT derive anything from it - their lattice
   * anchor comes from `index.json#bounds` (see `windTileOverlayView.getGridAnchor`).
   */
  modelBounds: Leaflet.LatLngBoundsExpression;
  /** Data source of the point forecast; every current provider uses Open-Meteo. */
  point: PointRequestConfig;
  /**
   * Map view used as a fallback for a provider: the centre of its model area.
   *
   * Per provider, because the model areas do not overlap: the centre of one model area holds no
   * data for another. `views/mapView` additionally fits the whole area on a first visit, so the
   * zoom here is only a fallback for provider switches and invalid stored views.
   */
  defaultView: { lat: number; lng: number; zoom: number };
  /**
   * Which wind overlay stack the provider uses. Single capability, read by every overlay decision
   * (raster image, archive arrows, tile pyramid) so no provider can end up in two stacks.
   *
   * `raster`: one `<timestamp>Z.webp` image per step (`updateOverlayForTimestampAction`) plus the
   * `<timestamp>Z_dir.pmtiles` arrows of `windArrowOverlayView`.
   * `tiles`: a `{z}/{x}/{y}.bin` pyramid that `windTileOverlayView` decodes and draws itself, so
   * neither an image nor a PMTiles archive is fetched.
   */
  windOverlay: 'raster' | 'tiles';
  /**
   * Whether station measurements exist for the provider's area.
   *
   * The only source is Bright Sky (DWD stations, Europe), so a CONUS-only model has none and the
   * "wind measurements" toggle stays disabled while it is active.
   */
  hasWindMeasurements: boolean;
};
