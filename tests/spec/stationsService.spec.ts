/**
 * Tests for src/services/stationsService.ts.
 *
 * The published catalogue mixes short and long key spellings, so the mapping and the failure
 * paths are pinned here instead of being re-verified in the browser.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchStations } from '../../src/services/stationsService';

/** Installs a `fetch` stub that answers with the given payload. */
function stubFetch(payload: unknown, ok = true, status = 200): void {
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok, status, json: () => Promise.resolve(payload) })));
}

describe('stationsService.fetchStations', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('maps the short key spelling', async () => {
    stubFetch([{ id: '001', name: 'S1', lat: 50, lon: 8, priority: 1 }]);

    const stations = await fetchStations();

    expect(stations).toEqual([{ id: '001', name: 'S1', lat: 50, lon: 8, priority: 1 }]);
  });

  it('maps the long key spelling', async () => {
    stubFetch([{ station_id: '002', station_name: 'S2', latitude: 51, longitude: 9 }]);

    const stations = await fetchStations();

    expect(stations).toEqual([{ id: '002', name: 'S2', lat: 51, lon: 9 }]);
  });

  it('drops entries that are not objects', async () => {
    stubFetch([null, 42, 'text', { id: '003', name: 'S3', lat: 52, lon: 10 }]);

    const stations = await fetchStations();

    expect(stations).toEqual([{ id: '003', name: 'S3', lat: 52, lon: 10 }]);
  });

  it('returns an empty list for a payload that is not an array', async () => {
    stubFetch({ stations: [] });

    await expect(fetchStations()).resolves.toEqual([]);
  });

  it('throws when the request fails', async () => {
    stubFetch(null, false, 404);

    await expect(fetchStations()).rejects.toThrow('404');
  });
});
