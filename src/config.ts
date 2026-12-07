import { D2, AROME, HRRR, RRFS, KNMI } from './weatherProvider/providerIds.ts';
import type * as Leaflet from 'leaflet';

export const EXPECTED_API_VERSION = "1.1.0"; // Deine gewünschte Version

export const CARTO_API_KEY = 'cb1_28i5_1_ccfb2588484de9213cc3f36f';

export const DEFAULT_MAP_VIEW = {
  lat: 48.3528,
  lng: 10.9043,
  zoom: 8,
} as const;

/**
 * Point forecast request against an Open-Meteo endpoint.
 *
 * Pure data: the shared `openMeteoProvider` composes the URL from it and keeps the invariants
 * (knots, UTC unix time, nearest cell) in one place, so a new Open-Meteo model is a config entry
 * instead of a new provider module.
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
   * data for another. `map-init` additionally fits the whole area on a first visit, so the zoom
   * here is only a fallback for provider switches and invalid stored views.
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

/**
 * Provider-specific default configuration accessible as `config.providers[providerId]`.
 * Consumers can read e.g. `providers[AROME].windOverlay`.
 */
export const providers: Record<string, ProviderConfig> = {
  [D2]: {
    baseUrl: "https://chriz76.github.io/icond2ruc-data/",
    modelBounds: [
      [43.0440, -4.1616],
      [58.1647, 20.5444]
    ],
    // Centre of the model area, so a switch from another model does not land on an empty map.
    defaultView: { lat: 50.6044, lng: 8.1914, zoom: 4 },
    windOverlay: "raster",
    hasWindMeasurements: true,
    // DWD ICON-D2 RUC (`dwd_icon_d2_ruc_native`): hourly wind *and* weather (WW) series, Central
    // Europe only. Requested hourly because DWD publishes neither 10 m wind nor weather codes
    // below one hour for the RUC - `minutely_15` would only interpolate these hourly fields, so
    // it carries no extra information.
    point: {
      endpoint: "https://api.open-meteo.com/v1/dwd-icon",
      model: "dwd_icon_d2_ruc_native",
      windContainer: "hourly",
      window: { forecastHours: 25, pastHours: 6 }
    }
  },
  [AROME]: {
    baseUrl: "https://chriz76.github.io/weather-data/",
    modelBounds: [
      [37.5, -12.0],
      [55.4, 16.0]
    ],
    // Centre of the model area (Western Europe), see `providers[D2].defaultView`.
    defaultView: { lat: 46.45, lng: 2.0, zoom: 4 },
    windOverlay: "raster",
    hasWindMeasurements: true,
    // `meteofrance_arome_seamless` with `temporal_resolution=native` answers with plain series
    // names in the `hourly` container (15-minute steps in the model area), so the shared reader
    // applies unchanged - verified against the live payload.
    point: {
      endpoint: "https://api.open-meteo.com/v1/forecast",
      model: "meteofrance_arome_seamless",
      windContainer: "hourly",
      window: { forecastDays: 4, forecastHours: 31, pastHours: 2, nativeResolution: true }
    }
  },
  [KNMI]: {
    // KNMI HARMONIE-AROME Europe (5.5 km), hourly runs to about +28 h. Same tile payload format
    // as HRRR/RRFS (`hrrr-wind-int16-delta`), so only the pyramid geometry differs: 0.05 deg and
    // max_zoom 6 instead of 0.025 deg and 7, which keeps the node count per tile identical.
    baseUrl: "https://knmi-europe.b-cdn.net/",
    // Same window as `bounds` of the index, which spans the model area from the Atlantic to the
    // western Ukraine.
    modelBounds: [
      [37.741558709543064, -42.07523973739734],
      [69.55000042408173, 38.75702000000001]
    ],
    // Centre of the model area (North Sea), see `providers[D2].defaultView`.
    defaultView: { lat: 53.646, lng: -1.659, zoom: 3 },
    windOverlay: "tiles",
    // Bright Sky only covers DWD stations in Europe, which is exactly this area.
    hasWindMeasurements: true,
    // HARMONIE-AROME publishes wind and weather hourly, so one hourly container is enough. The
    // six hours back let the table start at the run's first frame: the index begins at the run
    // hour, while the tiles are published about an hour later.
    point: {
      endpoint: "https://api.open-meteo.com/v1/forecast",
      model: "knmi_harmonie_arome_europe",
      windContainer: "hourly",
      window: { forecastHours: 30, pastHours: 2 }
    }
  },
  [HRRR]: {
    // NOAA HRRR (CONUS only). Origin of both the `index.json` and the tile pyramid its `tiles_url`
    // points at, so the timestamps of the index are exactly the ones the pyramid serves.
    baseUrl: "https://hrrr.b-cdn.net/",
    // Same window as `bounds` of the index: point forecast and tiles cover the same area.
    modelBounds: [
      [21.138, -134.096114],
      [52.615565, -60.918]
    ],
    // Centre of the model area, so a first visit with HRRR is not an empty map over Europe.
    defaultView: { lat: 36.877, lng: -97.507, zoom: 4 },
    windOverlay: "tiles",
    // Bright Sky only covers DWD stations in Europe.
    hasWindMeasurements: false,
    // NOAA HRRR: 15-minute wind series, CONUS only - outside it wind speed and direction come
    // back empty (gusts still do not, see `readForecast`). weather_code/is_day are only published
    // hourly, so they are requested for the same window.
    // The six hours back are what the table needs to start at the run's first frame: the tiles of
    // a run are published ~3 h after it started, so the buffer has roughly double the headroom.
    // `WeatherProviderModel` trims the series to the window the index publishes, so a wide request
    // costs payload but never adds columns; a run older than the buffer only shortens the head.
    // The 20 h horizon covers the pipeline's 18 h run window with margin and uses the same margin
    // for the hourly weather container.
    point: {
      endpoint: "https://api.open-meteo.com/v1/gfs",
      model: "gfs_hrrr",
      windContainer: "minutely_15",
      window: { forecastMinutely15: 80, pastMinutely15: 24, pastHours: 6, forecastHours: 20 }
    }
  },
  [RRFS]: {
    // NOAA RRFS (CONUS only), the successor to HRRR/RAP/NAM. Same window as HRRR, so both US
    // models cover the same spots and the tile geometry (0.025 deg, max_zoom 7) is unchanged.
    baseUrl: "https://rrfs.b-cdn.net/",
    modelBounds: [
      [21.138, -134.096114],
      [52.615565, -60.918]
    ],
    // Centre of the model area, see `providers[HRRR].defaultView`.
    defaultView: { lat: 36.877, lng: -97.507, zoom: 4 },
    windOverlay: "tiles",
    // Bright Sky only covers DWD stations in Europe.
    hasWindMeasurements: false,
    // The RRFS index mixes 15-minute frames (first hours after the run) with hourly ones, which
    // is exactly what `ncep_rrfs_seamless` serves: the 15-minute CONUS grid while it is published
    // and the hourly grid afterwards. The payload format is the HRRR one, so the tile decoder
    // needs no change. Same window as HRRR, see `providers[HRRR].point`.
    point: {
      endpoint: "https://api.open-meteo.com/v1/gfs",
      model: "ncep_rrfs_seamless",
      windContainer: "minutely_15",
      window: { forecastMinutely15: 80, pastMinutely15: 24, pastHours: 6, forecastHours: 20 }
    }
  }
};
