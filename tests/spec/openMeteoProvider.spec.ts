/**
 * Tests for the shared Open-Meteo provider.
 *
 * Each model is a config entry, so the tests pin the request a config entry produces instead of
 * re-testing the payload reader (see `openMeteo.spec.ts`).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { providers } from '../../src/config';
import { openMeteoProvider } from '../../src/weatherProvider/openMeteoProvider';
import { AROME, D2, HRRR, RRFS, KNMI } from '../../src/weatherProvider/providerIds';

const T0 = 1794150900;

const D2_CONFIG = providers[D2]!;
const AROME_CONFIG = providers[AROME]!;
const HRRR_CONFIG = providers[HRRR]!;
const RRFS_CONFIG = providers[RRFS]!;
const KNMI_CONFIG = providers[KNMI]!;

/** Model key (`YYYYMMDD_HHmm`) the reader must derive from a unix timestamp. */
function modelKey(seconds: number): string {
  return new Date(seconds * 1000).toISOString().replace(/[-:]/g, '').replace('T', '_').slice(0, 13);
}

function mockFetch(body: unknown, ok = true, status = 200) {
  const fetchMock = vi.fn().mockResolvedValue({ ok, status, json: async () => body });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('openMeteoProvider fetchForecast', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('requests ICON-D2 RUC with hourly wind, weather and the configured window', async () => {
    const fetchMock = mockFetch({
      latitude: 50.61,
      longitude: 8.2,
      hourly: {
        time: [T0],
        wind_speed_10m: [5.1],
        wind_gusts_10m: [8.2],
        wind_direction_10m: [90],
        weather_code: [3],
        is_day: [1]
      }
    });

    const forecast = await openMeteoProvider.fetchForecast({ lat: 50.6, lng: 8.19 }, D2_CONFIG);

    expect(forecast!.items).toHaveLength(1);
    expect(forecast!.items[0]).toMatchObject({
      fullKey: modelKey(T0),
      wind: 5.1,
      gust: 8.2,
      direction: 90,
      weatherCode: 3,
      isDay: true
    });
    // The cell is reported once per request, not on every step.
    expect(forecast!.modelCell).toEqual({ lat: 50.61, lng: 8.2 });
    expect(forecast!.items[0]).not.toHaveProperty('modelLat');

    const url = String(fetchMock.mock.calls[0]?.[0]);
    expect(url).toContain('https://api.open-meteo.com/v1/dwd-icon?');
    expect(url).toContain('models=dwd_icon_d2_ruc_native');
    expect(url).toContain('hourly=wind_speed_10m,wind_gusts_10m,wind_direction_10m,weather_code,is_day');
    expect(url).not.toContain('minutely_15');
    expect(url).toContain('forecast_hours=25');
    expect(url).toContain('past_hours=6');
    expect(url).toContain('latitude=50.6');
    expect(url).toContain('wind_speed_unit=kn');
    expect(url).toContain('cell_selection=nearest');
  });

  it('requests AROME with native temporal resolution', async () => {
    const fetchMock = mockFetch({
      hourly: {
        time: [T0],
        wind_speed_10m: [4.3],
        wind_gusts_10m: [4.5],
        wind_direction_10m: [47],
        weather_code: [0],
        is_day: [0]
      }
    });

    const forecast = await openMeteoProvider.fetchForecast({ lat: 48.3, lng: 11.15 }, AROME_CONFIG);

    expect(forecast!.items[0]).toMatchObject({ wind: 4.3, gust: 4.5, direction: 47, weatherCode: 0, isDay: false });

    const url = String(fetchMock.mock.calls[0]?.[0]);
    expect(url).toContain('https://api.open-meteo.com/v1/forecast?');
    expect(url).toContain('models=meteofrance_arome_seamless');
    expect(url).toContain('temporal_resolution=native');
    expect(url).toContain('forecast_hours=31');
    expect(url).toContain('past_hours=2');
    expect(url).toContain('forecast_days=4');
  });

  it('requests HRRR with a 15-minute wind container and hourly weather', async () => {
    const fetchMock = mockFetch({
      minutely_15: {
        time: [T0],
        wind_speed_10m: [15],
        wind_gusts_10m: [25],
        wind_direction_10m: [270]
      }
    });

    const forecast = await openMeteoProvider.fetchForecast({ lat: 39, lng: -98 }, HRRR_CONFIG);

    expect(forecast!.items).toHaveLength(1);

    const url = String(fetchMock.mock.calls[0]?.[0]);
    expect(url).toContain('https://api.open-meteo.com/v1/gfs?');
    expect(url).toContain('minutely_15=wind_speed_10m,wind_gusts_10m,wind_direction_10m');
    expect(url).toContain('hourly=weather_code,is_day');
    expect(url).toContain('models=gfs_hrrr');
    expect(url).toContain('forecast_minutely_15=80');
    expect(url).toContain('past_minutely_15=24');
    expect(url).toContain('past_hours=6');
    expect(url).toContain('forecast_hours=20');
    expect(url).toContain('latitude=39');
  });

  it('requests RRFS through the seamless model so 15-minute and hourly frames are covered', async () => {
    const fetchMock = mockFetch({
      minutely_15: {
        time: [T0],
        wind_speed_10m: [12],
        wind_gusts_10m: [20],
        wind_direction_10m: [300]
      }
    });

    const forecast = await openMeteoProvider.fetchForecast({ lat: 39, lng: -98 }, RRFS_CONFIG);

    expect(forecast!.items).toHaveLength(1);

    const url = String(fetchMock.mock.calls[0]?.[0]);
    expect(url).toContain('https://api.open-meteo.com/v1/gfs?');
    expect(url).toContain('models=ncep_rrfs_seamless');
    expect(url).toContain('minutely_15=wind_speed_10m,wind_gusts_10m,wind_direction_10m');
    expect(url).toContain('hourly=weather_code,is_day');
    expect(url).toContain('forecast_minutely_15=80');
    expect(url).toContain('past_minutely_15=24');
  });

  it('requests KNMI HARMONIE-AROME from the Europe hourly container', async () => {
    const fetchMock = mockFetch({
      latitude: 52.29,
      longitude: 4.73,
      hourly: {
        time: [T0],
        wind_speed_10m: [18],
        wind_gusts_10m: [26],
        wind_direction_10m: [245],
        weather_code: [61],
        is_day: [1]
      }
    });

    const forecast = await openMeteoProvider.fetchForecast({ lat: 52.3, lng: 4.75 }, KNMI_CONFIG);

    expect(forecast!.items[0]).toMatchObject({ wind: 18, gust: 26, direction: 245, weatherCode: 61, isDay: true });

    const url = String(fetchMock.mock.calls[0]?.[0]);
    expect(url).toContain('https://api.open-meteo.com/v1/forecast?');
    expect(url).toContain('models=knmi_harmonie_arome_europe');
    expect(url).toContain('hourly=wind_speed_10m,wind_gusts_10m,wind_direction_10m,weather_code,is_day');
    expect(url).not.toContain('minutely_15');
    expect(url).toContain('forecast_hours=30');
    expect(url).toContain('past_hours=6');
  });

  it('throws when Open-Meteo answers with an error status', async () => {
    mockFetch({}, false, 500);

    await expect(openMeteoProvider.fetchForecast({ lat: 50.6, lng: 8.19 }, D2_CONFIG)).rejects.toThrow('500');
  });

  it('throws when the payload carries no wind series', async () => {
    mockFetch({ hourly_units: {} });

    await expect(openMeteoProvider.fetchForecast({ lat: 50.6, lng: 8.19 }, D2_CONFIG)).rejects.toThrow(
      'Open-Meteo payload invalid'
    );
  });

  it('returns null without a location', async () => {
    await expect(openMeteoProvider.fetchForecast(null, D2_CONFIG)).resolves.toBeNull();
  });

  it('reads index.json from the configured base URL', async () => {
    const fetchMock = mockFetch({
      api_version: '1.1.0',
      run: '20261028_1600',
      available_timestamps: ['20261028_1600'],
      tiles_url: 'runs/20261028_1600/tiles/{timestamp}/{z}/{x}/{y}.bin',
      format: { id: 'hrrr-wind-int16-delta', scale: 0.05 },
      pyramid: { max_zoom: 7, resolution_deg: 0.025 }
    });

    const index = await openMeteoProvider.fetchIndex(HRRR_CONFIG);

    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('https://hrrr.b-cdn.net/index.json');
    expect(index.run).toBe('20261028_1600');
    expect(index.pyramid?.max_zoom).toBe(7);
    expect(index.format?.id).toBe('hrrr-wind-int16-delta');
  });
});
