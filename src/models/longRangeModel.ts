import { EVENTS, emit } from '../utils/events';
import type { LongRangeModel as LongRangeModelConfig } from '../config/longRangeModels';
import type { ForecastItem, LatLng } from '../types';

/**
 * State of the long-range screen.
 *
 * A factory instead of a class (see the module rules in `.github/copilot-instructions.md`): the
 * state lives in the closure, the event target stays an implementation detail, and the returned
 * object is the complete public API the view and the controller use.
 */

export type LongRangeStatus = 'idle' | 'loading' | 'ready' | 'error';

/** Table resolution of the long-range screen. */
export type LongRangeTableMode = 'compact' | 'full';

type LongRangeState = {
  isOpen: boolean;
  latLng: LatLng | null;
  models: LongRangeModelConfig[];
  selectedModelId: string | null;
  series: ForecastItem[] | null;
  status: LongRangeStatus;
  error: string | null;
  tableMode: LongRangeTableMode;
};

/** Public API of the long-range model. */
export type LongRangeModel = {
  addEventListener: EventTarget['addEventListener'];
  removeEventListener: EventTarget['removeEventListener'];
  readonly isOpen: boolean;
  readonly latLng: LatLng | null;
  readonly models: LongRangeModelConfig[];
  readonly selectedModelId: string | null;
  readonly selectedModel: LongRangeModelConfig | null;
  readonly series: ForecastItem[] | null;
  readonly status: LongRangeStatus;
  readonly error: string | null;
  readonly tableMode: LongRangeTableMode;
  /** Opens the screen and resets every loaded series. */
  open: (latLng: LatLng, models: LongRangeModelConfig[], modelId: string | null) => void;
  /** Closes the screen; the loaded series are kept for the next open. */
  close: () => void;
  /** Marks a model as selected and drops the previous series. */
  selectModel: (modelId: string) => void;
  /** Enters the loading state for a model. */
  setLoading: (modelId: string) => void;
  /** Stores a loaded series; ignored for a model the user has already left. */
  setSeries: (modelId: string, series: ForecastItem[]) => void;
  /** Stores a load error; ignored for a model the user has already left. */
  setError: (modelId: string, message: string) => void;
  /** Switches the table between the daytime and the hourly view. */
  setTableMode: (mode: LongRangeTableMode) => void;
};

/**
 * Creates the long-range model.
 * @returns The long-range model.
 */
export const createLongRangeModel = (): LongRangeModel => {
  const emitter = new EventTarget();
  const state: LongRangeState = {
    isOpen: false,
    latLng: null,
    models: [],
    selectedModelId: null,
    series: null,
    status: 'idle',
    error: null,
    tableMode: 'compact'
  };

  const notify = (): void => emit(emitter, EVENTS.modelLongRangeChanged);

  return {
    addEventListener: emitter.addEventListener.bind(emitter),
    removeEventListener: emitter.removeEventListener.bind(emitter),

    get isOpen(): boolean { return state.isOpen; },
    get latLng(): LatLng | null { return state.latLng; },
    get models(): LongRangeModelConfig[] { return state.models; },
    get selectedModelId(): string | null { return state.selectedModelId; },
    get selectedModel(): LongRangeModelConfig | null {
      return state.models.find((model) => model.id === state.selectedModelId) ?? null;
    },
    get series(): ForecastItem[] | null { return state.series; },
    get status(): LongRangeStatus { return state.status; },
    get error(): string | null { return state.error; },
    get tableMode(): LongRangeTableMode { return state.tableMode; },

    open(latLng: LatLng, models: LongRangeModelConfig[], modelId: string | null): void {
      state.isOpen = true;
      state.latLng = latLng;
      state.models = [...models];
      state.selectedModelId = modelId;
      state.series = null;
      state.status = modelId === null ? 'error' : 'loading';
      state.error = modelId === null ? 'No long-range model covers this point.' : null;
      notify();
    },

    close(): void {
      state.isOpen = false;
      notify();
    },

    selectModel(modelId: string): void {
      if (state.selectedModelId === modelId) return;
      state.selectedModelId = modelId;
      state.series = null;
      state.status = 'loading';
      state.error = null;
      notify();
    },

    setLoading(modelId: string): void {
      if (state.selectedModelId !== modelId) return;
      state.series = null;
      state.status = 'loading';
      state.error = null;
      notify();
    },

    setSeries(modelId: string, series: ForecastItem[]): void {
      if (state.selectedModelId !== modelId) return;
      state.series = series;
      state.status = series.length > 0 ? 'ready' : 'error';
      state.error = series.length > 0 ? null : 'The model returned no forecast for this point.';
      notify();
    },

    setError(modelId: string, message: string): void {
      if (state.selectedModelId !== modelId) return;
      state.series = null;
      state.status = 'error';
      state.error = message;
      notify();
    },

    setTableMode(mode: LongRangeTableMode): void {
      if (state.tableMode === mode) return;
      state.tableMode = mode;
      notify();
    }
  };
};

/** App-wide long-range model, mirroring the other module singletons. */
export const longRangeModel = createLongRangeModel();
