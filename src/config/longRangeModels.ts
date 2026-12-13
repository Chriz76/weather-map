import type { LatLngBoundsExpression } from 'leaflet';
import { AROME, D2, HRRR, KNMI, RRFS } from './providerIds';
import { providers } from './providers';

/**
 * Long-range point forecast catalogue.
 *
 * Data only. Every entry is served by the generic Open-Meteo endpoint, which accepts a `models`
 * parameter and up to 16 days, so a new long-range model is a new entry here - no request code.
 * Regional entries reuse the map provider's `modelBounds` where the areas are identical instead
 * of duplicating the boxes.
 *
 * The rapid-update variants (ICON-D2 RUC, AROME PI) are deliberately absent: they end after a few
 * hours. This screen is the continuation *after* the map, so it offers the regular models.
 */

/** Shared endpoint of the long-range screen (supports `models` and `forecast_hours`). */
export const LONG_RANGE_ENDPOINT = 'https://api.open-meteo.com/v1/forecast';

export type LongRangeModel = {
  /** Stable id used by the UI and the request. */
  id: string;
  /** Short label of the model chip. */
  label: string;
  /** Open-Meteo `models` parameter. */
  model: string;
  /** Hours after the run the model publishes. */
  horizonHours: number;
  /** Nominal grid resolution in kilometres, shown as a chip hint. */
  resolutionKm: number;
  /** Map provider ids this model is the natural continuation of. */
  families: string[];
  /** Model area; `null` for global models, which are offered everywhere. */
  bounds: LatLngBoundsExpression | null;
};

/** ICON-EU domain: Europe from the Atlantic to the Black Sea. */
const ICON_EU_BOUNDS: LatLngBoundsExpression = [
  [29.5, -23.5],
  [70.5, 62.5]
];

/** AROME France HD domain, deliberately tighter than the provider's seamless box. */
const AROME_FRANCE_BOUNDS: LatLngBoundsExpression = [
  [41.5, -6.5],
  [51.8, 11.5]
];

/**
 * Catalogue in family order. The availability helper sorts by horizon, so the chip row always
 * runs from the shortest to the longest range.
 */
export const longRangeModels: readonly LongRangeModel[] = [
  {
    id: 'icon-d2',
    label: 'ICON-D2',
    model: 'dwd_icon_d2',
    horizonHours: 48,
    resolutionKm: 2.1,
    families: [D2, KNMI],
    bounds: providers[D2]?.modelBounds ?? null
  },
  {
    id: 'icon-eu',
    label: 'ICON-EU',
    model: 'dwd_icon_eu',
    horizonHours: 120,
    resolutionKm: 6.5,
    families: [D2, KNMI],
    bounds: ICON_EU_BOUNDS
  },
  {
    id: 'icon',
    label: 'ICON',
    model: 'dwd_icon_global',
    horizonHours: 180,
    resolutionKm: 13,
    families: [D2, KNMI],
    // ICON is global, but the app offers it as the DWD long-range step of the European ladder.
    // Bounding it to the ICON-EU area keeps the US list at RRFS/NBM/GFS/ECMWF.
    bounds: ICON_EU_BOUNDS
  },
  {
    id: 'arome',
    label: 'AROME',
    model: 'meteofrance_arome_france_hd',
    horizonHours: 48,
    resolutionKm: 1.5,
    families: [AROME],
    bounds: AROME_FRANCE_BOUNDS
  },
  {
    id: 'arpege',
    label: 'ARPEGE',
    model: 'meteofrance_arpege_europe',
    horizonHours: 96,
    resolutionKm: 11,
    families: [AROME],
    bounds: providers[AROME]?.modelBounds ?? null
  },
  {
    id: 'rrfs',
    label: 'RRFS',
    model: 'ncep_rrfs_conus',
    horizonHours: 84,
    resolutionKm: 3,
    families: [HRRR, RRFS],
    bounds: providers[HRRR]?.modelBounds ?? null
  },
  {
    id: 'nbm',
    label: 'NBM',
    model: 'ncep_nbm_conus',
    horizonHours: 264,
    resolutionKm: 2.5,
    families: [HRRR, RRFS],
    bounds: providers[HRRR]?.modelBounds ?? null
  },
  {
    id: 'ecmwf',
    label: 'ECMWF',
    model: 'ecmwf_ifs025',
    horizonHours: 360,
    resolutionKm: 25,
    families: [],
    bounds: null
  },
  {
    id: 'gfs',
    label: 'GFS',
    model: 'gfs_global',
    horizonHours: 384,
    resolutionKm: 13,
    families: [],
    bounds: null
  }
];
