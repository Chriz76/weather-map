import type { Station } from '../types';

/**
 * Station catalogue published with the app (`public/assets/stations.json`).
 *
 * The file is a flat array whose entries mix the short (`id`, `lat`, `lon`) and the long
 * (`station_id`, `latitude`, `longitude`) key spelling, so both are accepted. Import as a
 * namespace, e.g. `stationsService.fetchStations()`.
 */

const STATIONS_URL = '/assets/stations.json';

/**
 * Maps one raw entry of the catalogue.
 *
 * `exactOptionalPropertyTypes` forbids assigning `undefined` to an optional field, so the
 * present values are added one by one instead of building the object in one literal.
 * @param value Raw entry.
 * @returns The station, or null when the entry is not an object.
 */
function toStation(value: unknown): Station | null {
  if (value === null || typeof value !== 'object') return null;

  const record = value as Record<string, unknown>;
  const id = typeof record['id'] === 'string' ? record['id'] : (typeof record['station_id'] === 'string' ? record['station_id'] : undefined);
  const name = typeof record['name'] === 'string' ? record['name'] : (typeof record['station_name'] === 'string' ? record['station_name'] : undefined);
  const lat = typeof record['lat'] === 'number' ? record['lat'] : (typeof record['latitude'] === 'number' ? record['latitude'] : undefined);
  const lon = typeof record['lon'] === 'number' ? record['lon'] : (typeof record['longitude'] === 'number' ? record['longitude'] : undefined);
  const priority = typeof record['priority'] === 'number' ? record['priority'] : undefined;

  const station: Station = {};
  if (id !== undefined) station.id = id;
  if (name !== undefined) station.name = name;
  if (lat !== undefined) station.lat = lat;
  if (lon !== undefined) station.lon = lon;
  if (priority !== undefined) station.priority = priority;
  return station;
}

/**
 * Loads and maps the station catalogue.
 *
 * A payload that is not an array yields an empty list: the caller then shows no station values,
 * which is the same state as a successful load of an empty file.
 * @returns The parsed stations, in file order.
 * @throws {Error} When the request fails, so the caller can decide how loud to be about it.
 */
export async function fetchStations(): Promise<Station[]> {
  const response = await fetch(STATIONS_URL);
  if (!response.ok) throw new Error(`stations.json could not be loaded (${response.status})`);

  const payload: unknown = await response.json();
  if (!Array.isArray(payload)) return [];

  return payload
    .map(toStation)
    .filter((station): station is Station => station !== null);
}
