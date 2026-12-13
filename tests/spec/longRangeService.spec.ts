import { afterEach, describe, expect, it, vi } from 'vitest';
import { longRangeModels } from '../../src/config/longRangeModels';
import {
  buildLongRangePointRequest,
  fetchLongRangeForecast
} from '../../src/services/longRangeService';

const T0 = 1794150900;

function model(id: string) {
  const entry = longRangeModels.find((candidate) => candidate.id === id);
  if (!entry) throw new Error(`Unknown test model ${id}`);
  return entry;
}

describe('long-range service', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('builds an hourly request on the generic Open-Meteo endpoint', () => {
    const request = buildLongRangePointRequest(model('gfs'));

    expect(request.endpoint).toBe('https://api.open-meteo.com/v1/forecast');
    expect(request.model).toBe('gfs_global');
    expect(request.windContainer).toBe('hourly');
    expect(request.window).toEqual({ forecastHours: 384 });
  });

  it('requests the model horizon and reads the series', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        latitude: 46.5,
        longitude: 9.5,
        hourly: {
          time: [T0],
          wind_speed_10m: [12.4],
          wind_gusts_10m: [18.1],
          wind_direction_10m: [210],
          weather_code: [3],
          is_day: [1]
        }
      })
    });
    vi.stubGlobal('fetch', fetchMock);

    const forecast = await fetchLongRangeForecast({ lat: 46.5, lng: 9.5 }, model('icon-d2'));

    expect(forecast.items).toHaveLength(1);
    expect(forecast.items[0]).toMatchObject({ wind: 12.4, gust: 18.1, direction: 210, weatherCode: 3 });

    const url = String(fetchMock.mock.calls[0]?.[0] ?? '');
    expect(url).toContain('models=dwd_icon_d2');
    expect(url).toContain('forecast_hours=48');
    expect(url).toContain('wind_speed_unit=kn');
    expect(url).toContain('timeformat=unixtime');
  });

  it('throws when the payload carries no wind series', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({}) }));

    await expect(fetchLongRangeForecast({ lat: 46.5, lng: 9.5 }, model('icon'))).rejects.toThrow(
      'Open-Meteo payload invalid'
    );
  });
});
