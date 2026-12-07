import type { ProviderConfig } from '../config';

export type LatLng = { lat: number; lng: number };

export interface WindData {
  speed?: number | null; // knots
  gust?: number | null; // knots
  direction?: number | null; // degrees 0-360
  temperature?: number | null; // °C
  timestamp?: string | Date | null; // ISO or Date
}

export interface ForecastItem {
  hour: string;
  wind: number;
  gust: number;
  direction: number | null;
  fullKey: string;
  /** WMO weather code (Open-Meteo `weather_code`); absent for providers without weather data. */
  weatherCode?: number | null;
  /** Daylight flag reported next to the weather code; `null` when unavailable. */
  isDay?: boolean | null;
}

/** Centre of the model grid cell a point forecast was read from. */
export interface ModelCell { lat: number; lng: number }

/**
 * Point forecast of one location.
 *
 * The grid cell is reported once per request, not once per step: Open-Meteo resolves it per
 * request, so repeating the same two numbers on every item would only duplicate them.
 */
export interface PointForecast {
  items: ForecastItem[];
  /** Cell centre, or null when the provider reports none. */
  modelCell: ModelCell | null;
}

export interface Station {
  id?: string | number;
  station_id?: string | number;
  station_name?: string;
  name?: string;
  lat?: number;
  lon?: number;
  latitude?: number;
  longitude?: number;
  priority?: number;
  windData?: WindData | null;
  [key: string]: unknown;
}

export interface MapState { lat: number; lng: number; zoom: number }

export type ProviderId = string;

/** Inclusive tile-row range `[yMin, yMax]` of one covered tile column. */
export type TileRowRange = [number, number];

/** Covered tiles of one pyramid level: tile column (as string) -> row ranges. */
export type TileCoverageLevel = Record<string, TileRowRange[]>;

/** Covered tiles of a pyramid: zoom (as string) -> columns, as published in `index.json`. */
export type TileCoverage = Record<string, TileCoverageLevel>;

/** Geographic extent of the wind archive in degrees. */
export interface TileBounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

/** Shape of the stored pyramid (`pyramid` of `index.json`). */
export interface TilePyramidInfo {
  min_zoom?: number;
  max_zoom?: number;
  resolution_deg?: number;
  tile_ext?: string;
}

/** Binary layout of one tile (`format` of `index.json`). */
export interface TileFormatInfo {
  id?: string;
  version?: number;
  encoding?: string;
  scale?: number;
  sentinel?: number;
}

export interface IndexData {
  api_version?: string;
  available_timestamps?: string[];
  generated_at?: string | null;
  current_hour?: string | null;
  /** Model run the published tiles belong to, e.g. `20261027_1500`. */
  run?: string;
  /**
   * Tile pyramid of the run, relative to the provider root, e.g.
   * `runs/20261027_1500/tiles/{timestamp}/{z}/{x}/{y}.bin`.
   *
   * The run is part of the path, so every run publishes under fresh URLs - tiles need no cache
   * buster, and a stale index can only ever point at a complete run.
   */
  tiles_url?: string;
  /**
   * Tiles the run really stores. An entry that is missing does not mean "no data"; only an
   * existing level that does not list the column may be treated as empty.
   */
  coverage?: TileCoverage;
  bounds?: TileBounds;
  pyramid?: TilePyramidInfo;
  format?: TileFormatInfo;
  [key: string]: unknown;
}

/**
 * Data source of a provider's forecast.
 *
 * The registry key (`config.providers`) already identifies the provider, so the implementation
 * carries no id of its own: one instance can serve every config entry.
 */
export interface Provider {
  fetchIndex(config: ProviderConfig): Promise<IndexData>;
  fetchForecast(latlng: LatLng | null, config: ProviderConfig): Promise<PointForecast | null>;
}
