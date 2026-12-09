import type { ForecastItem, LatLng, ModelCell, TileBounds, TileCoverage, TileFormatInfo, TilePyramidInfo } from '../types';

/**
 * Per-provider state of `weatherProviderModel`, grouped by the domain it belongs to.
 *
 * The groups make the model's responsibilities visible: run metadata (timestamps), the tile
 * pyramid an index publishes, the point data of the selected location, and the load errors the
 * UI renders. Nothing here depends on DOM, events or the active provider.
 */

/** Wind values of the selected point at the active timestamp. */
export type WindValues = {
  speed: number | null;
  gust: number | null;
  direction: number | null;
};

/**
 * Complete state of one provider.
 *
 * The field order documents the four domains the model serves: run metadata, the tile pyramid of
 * the active run, the point data of the selected location, and the load errors the UI renders.
 * Every registered provider owns an independent instance, so nothing can leak between models.
 */
export type ProviderState = {
  // --- run metadata ---
  availableTimestamps: string[];
  modelGeneratedAt: string | null;
  modelCurrentHour: string | null;
  activeTimestampIndex: number;
  lastIndexSync: Date | null;

  // --- tile pyramid of the active run (`index.json` tile blocks) ---
  /** Relative tile template of the index (`{timestamp}/{z}/{x}/{y}` placeholders). */
  windTilesUrlTemplate: string | null;
  /** Tiles the run really stores, or null when the index has no coverage block. */
  windTileCoverage: TileCoverage | null;
  /** Pyramid geometry of the index (`pyramid` block). */
  windPyramid: TilePyramidInfo | null;
  /** Payload encoding of the index (`format` block). */
  windTileFormat: TileFormatInfo | null;
  /**
   * Model area of the index (`bounds` block).
   *
   * Its south-west corner is the lattice anchor of the pyramid (see `windTileOverlayView`), so it
   * is kept as part of the tile metadata and never as a config value.
   */
  windTileBounds: TileBounds | null;

  // --- point data of the selected location ---
  locationContext: { latLng: LatLng } | null;
  windData: WindValues | null;
  forecast: ForecastItem[] | null;
  /** Grid cell the active point forecast was read from; null when unknown. */
  modelCell: ModelCell | null;

  // --- load errors ---
  indexLoadError: string | null;
  overlayLoadError: string | null;
  pointDataLoadError: string | null;
  apiMismatchError: string | null;
  startupError: string | null;
};

/**
 * Fresh state of one provider.
 * @returns A fully initialised, independent provider state.
 */
export function createProviderState(): ProviderState {
  return {
    availableTimestamps: [],
    modelGeneratedAt: null,
    modelCurrentHour: null,
    activeTimestampIndex: 0,
    lastIndexSync: null,
    windTilesUrlTemplate: null,
    windTileCoverage: null,
    windPyramid: null,
    windTileFormat: null,
    windTileBounds: null,
    locationContext: null,
    windData: null,
    forecast: null,
    modelCell: null,
    indexLoadError: null,
    overlayLoadError: null,
    pointDataLoadError: null,
    apiMismatchError: null,
    startupError: null
  };
}

/**
 * Whether any load error is set.
 * @param state State of one provider.
 * @returns `true` when the UI should show an error.
 */
export function hasLoadError(state: ProviderState): boolean {
  return Boolean(state.apiMismatchError || state.startupError || state.indexLoadError || state.overlayLoadError || state.pointDataLoadError);
}

/**
 * Combines the set errors into one message, most severe first.
 *
 * The order decides what the notification view shows on top: an api mismatch wins over a startup
 * error, which wins over the per-step load errors.
 * @param state State of one provider.
 * @returns One line per error, empty when nothing is set.
 */
export function loadErrorMessage(state: ProviderState): string {
  return [state.apiMismatchError, state.startupError, state.indexLoadError, state.pointDataLoadError, state.overlayLoadError]
    .filter((message): message is string => Boolean(message))
    .join('\n');
}
