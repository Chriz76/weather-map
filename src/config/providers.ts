import { D2, AROME, HRRR, RRFS, KNMI } from './providerIds';
import type { ProviderConfig } from './providerTypes';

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
      window: { forecastHours: 30, pastHours: 6 }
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
