import * as timeUtils from '../utils/time';
import * as forecastWindow from '../utils/forecastWindow';
import { EVENTS, emit } from '../utils/events';
import { logger } from '../utils/logger';
import { providers as providerConfig } from '../config';
import { createProviderState, hasLoadError as hasAnyLoadError, loadErrorMessage as buildLoadErrorMessage } from './providerState';
import { HRRR } from '../weatherProvider/providerIds';
import type { ProviderState } from './providerState';
import type { ForecastItem, IndexData, LatLng, ModelCell, PointForecast, TileBounds, TileCoverage, TileFormatInfo, TilePyramidInfo } from '../types';

export class WeatherProviderModel extends EventTarget {
  private providerModels: Record<string, ProviderState>;
  private activeProviderId: string;
  private _globalLastClickedLatLng: LatLng | null = null;

  constructor() {
    super();
    this.providerModels = Object.fromEntries(
      Object.keys(providerConfig).map((id) => [id, createProviderState()])
    );

    // Default for a first visit (no URL parameter, no stored provider): HRRR, so the app opens
    // centred on the CONUS model area (see `providers[HRRR].defaultView`).
    this.activeProviderId = HRRR;
  }

  getActiveProviderId(): string { return this.activeProviderId; }

  setActiveProvider(id: string): void {
    if (this.activeProviderId === id || !this.providerModels[id]) return;
    this.activeProviderId = id;
    this.removePointData(false);
    // Payload-free notification: views read the active provider from the model (see MVC guideline).
    emit(this, EVENTS.modelProviderChanged);
  }

  private _getActiveModel(): ProviderState {
    const state = this.providerModels[this.activeProviderId];
    if (!state) throw new Error(`No state registered for provider ${this.activeProviderId}`);
    return state;
  }

  get availableTimestamps(): string[] { return this._getActiveModel().availableTimestamps; }
  get modelGeneratedAt(): string | null { return this._getActiveModel().modelGeneratedAt; }
  get modelCurrentHour(): string | null { return this._getActiveModel().modelCurrentHour; }
  get windTilesUrlTemplate(): string | null { return this._getActiveModel().windTilesUrlTemplate; }
  get windTileCoverage(): TileCoverage | null { return this._getActiveModel().windTileCoverage; }
  get windPyramid(): TilePyramidInfo | null { return this._getActiveModel().windPyramid; }
  get windTileFormat(): TileFormatInfo | null { return this._getActiveModel().windTileFormat; }
  /** Model area of the active run; its south-west corner anchors the arrow lattice. */
  get windTileBounds(): TileBounds | null { return this._getActiveModel().windTileBounds; }
  get windData(): ProviderState['windData'] { return this._getActiveModel().windData; }
  get windSpeed(): number | null { return this._getActiveModel().windData?.speed ?? null; }
  get windDirection(): number | null { return this._getActiveModel().windData?.direction ?? null; }
  get windGust(): number | null { return this._getActiveModel().windData?.gust ?? null; }
  /**
   * Point forecast of the clicked location, trimmed to the run's published window.
   *
   * Every consumer (forecast table, popup wind values) only needs the steps the timeline can show,
   * so the trimming happens once here instead of in each view.
   */
  get forecast(): ForecastItem[] | null {
    const state = this._getActiveModel();
    return state.forecast ? forecastWindow.clampToModelWindow(state.forecast, state.availableTimestamps) : null;
  }
  /**
   * Grid cell of the active point forecast.
   *
   * Open-Meteo answers with the cell it resolved, not with the requested coordinate. The marker
   * view logs it next to the clicked coordinate; the popup itself shows no coordinates. Null for
   * providers that report no cell.
   */
  get pointModelCell(): ModelCell | null { return this._getActiveModel().modelCell; }
  get lastClickedLatLng(): LatLng | null { return this._globalLastClickedLatLng ?? null; }
  get lastIndexSync(): Date | null { return this._getActiveModel().lastIndexSync ?? null; }

  setLastIndexSync(date: Date | null): void {
    this._getActiveModel().lastIndexSync = date;
    emit(this, EVENTS.modelLastIndexSyncUpdated);
  }

  get activeTimestampIndex(): number { return this._getActiveModel().activeTimestampIndex; }
  get indexLoadError(): string | null { return this._getActiveModel().indexLoadError; }
  get overlayLoadError(): string | null { return this._getActiveModel().overlayLoadError; }
  get pointDataLoadError(): string | null { return this._getActiveModel().pointDataLoadError; }
  get apiMismatchError(): string | null { return this._getActiveModel().apiMismatchError; }
  get startupError(): string | null { return this._getActiveModel().startupError; }

  get hasLoadError(): boolean {
    return hasAnyLoadError(this._getActiveModel());
  }

  get loadErrorMessage(): string {
    return buildLoadErrorMessage(this._getActiveModel());
  }

  get activeTimestamp(): string | null { return this._getActiveModel().availableTimestamps[this._getActiveModel().activeTimestampIndex] || null; }

  getTimestamp(idx: number): string | null { return this._getActiveModel().availableTimestamps[idx] || null; }

  setIndexLoadError(message: string | null): void {
    this._getActiveModel().indexLoadError = message;
    emit(this, EVENTS.modelIndexLoadErrorChanged);
    emit(this, EVENTS.modelLoadErrorChanged);
  }

  setOverlayLoadError(message: string | null): void {
    this._getActiveModel().overlayLoadError = message;
    emit(this, EVENTS.modelOverlayLoadErrorChanged);
    emit(this, EVENTS.modelLoadErrorChanged);
  }

  setPointDataLoadError(message: string | null): void {
    this._getActiveModel().pointDataLoadError = message;
    emit(this, EVENTS.modelPointDataLoadErrorChanged);
    emit(this, EVENTS.modelLoadErrorChanged);
  }

  setApiMismatchError(message: string | null): void {
    this._getActiveModel().apiMismatchError = message;
    emit(this, EVENTS.modelApiMismatchErrorChanged);
    emit(this, EVENTS.modelLoadErrorChanged);
  }

  setStartupError(message: string | null): void {
    this._getActiveModel().startupError = message;
    emit(this, EVENTS.modelStartupErrorChanged);
    emit(this, EVENTS.modelLoadErrorChanged);
  }

  private _setWindDataForActiveTimestamp(): void {
    const model = this._getActiveModel();
    const forecast = this.forecast;
    if (!forecast || !this.activeTimestamp) {
      model.windData = null;
      return;
    }

    const matchingIndex = timeUtils.findMatchingTimestampIndexBy(forecast, this.activeTimestamp, (item) => item.fullKey);
    const entry = matchingIndex >= 0 ? forecast[matchingIndex] : forecast[0];
    model.windData = entry ? { speed: entry.wind, gust: entry.gust, direction: entry.direction ?? null } : null;
  }

  setActiveTimestampIndex(i: number): void {
    const maxIndex = this._getActiveModel().availableTimestamps.length;
    if (i < 0 || (maxIndex > 0 && i >= maxIndex)) {
      logger.warn(`Index ${i} is out of bounds!`);
      return;
    }

    this._getActiveModel().activeTimestampIndex = i;
    this._setWindDataForActiveTimestamp();
    emit(this, EVENTS.modelTimestampIndexUpdated);

    if (this._getActiveModel().locationContext) {
      emit(this, EVENTS.modelForecastDataUpdated);
      emit(this, EVENTS.modelWindspeedUpdated);
    }
  }

  setIndexMetadata(indexData: IndexData, prevActiveTimestamp: string | null = null): void {
    const sortedTimestamps = (indexData.available_timestamps || []).sort();
    const reference = prevActiveTimestamp || this.activeTimestamp;
    const activeIndex = timeUtils.determineActiveIndex(sortedTimestamps, reference);

    this._getActiveModel().availableTimestamps = sortedTimestamps;
    this._getActiveModel().activeTimestampIndex = activeIndex;
    this._getActiveModel().modelGeneratedAt = indexData.generated_at ?? null;
    this._getActiveModel().modelCurrentHour = indexData.current_hour ?? null;
    // The index owns the pyramid layout: template, coverage, geometry and encoding are replaced
    // as a set, so a run without metadata can never keep serving the previous run's tiles.
    this._getActiveModel().windTilesUrlTemplate = indexData.tiles_url ?? null;
    this._getActiveModel().windTileCoverage = indexData.coverage ?? null;
    this._getActiveModel().windPyramid = indexData.pyramid ?? null;
    this._getActiveModel().windTileFormat = indexData.format ?? null;
    this._getActiveModel().windTileBounds = indexData.bounds ?? null;
    this.setIndexLoadError(null);

    this._setWindDataForActiveTimestamp();

    emit(this, EVENTS.modelTimestampsUpdated);
    emit(this, EVENTS.modelTimestampIndexUpdated);
    emit(this, EVENTS.modelMetadataUpdated);

    if (this._getActiveModel().locationContext) {
      emit(this, EVENTS.modelForecastDataUpdated);
      emit(this, EVENTS.modelWindspeedUpdated);
    }
  }

  /**
   * Stores point data for a clicked location.
   * @param latlng Clicked position.
   * @param point Forecast series plus the grid cell it came from, or null when loading failed.
   */
  setPointData(latlng: LatLng, point: PointForecast | null): void {
    this._getActiveModel().locationContext = { latLng: latlng };
    this._globalLastClickedLatLng = latlng;
    this.setPointDataLoadError(null);

    this._getActiveModel().forecast = point?.items ?? null;
    this._getActiveModel().modelCell = point?.modelCell ?? null;

    this._setWindDataForActiveTimestamp();
    emit(this, EVENTS.modelLocationUpdated);
    emit(this, EVENTS.modelForecastDataUpdated);
    emit(this, EVENTS.modelWindspeedUpdated);
  }

  removePointData(resetGlobalLastClickedLatLng = true): void {
    if (resetGlobalLastClickedLatLng) this._globalLastClickedLatLng = null;
    this._getActiveModel().locationContext = null;
    this._getActiveModel().forecast = null;
    this._getActiveModel().modelCell = null;
    this._getActiveModel().windData = null;
    emit(this, EVENTS.modelLocationUpdated);
    emit(this, EVENTS.modelForecastDataUpdated);
    emit(this, EVENTS.modelWindspeedUpdated);
  }
}

export const weatherProviderModel = new WeatherProviderModel();
