import { EVENTS, emit } from '../utils/events';

/** UI state model */
export type ToastPayload = { message: string };

type UiState = {
  activeOverlayUrl: string | null;
  isLocating: boolean;
  isActiveLoading: boolean;
  isLoadingModal: boolean;
  toast: string | ToastPayload | null;
  showWindMeasurements: boolean;
};

/** Public API of the UI state model. */
export type UiStateModel = {
  addEventListener: EventTarget['addEventListener'];
  removeEventListener: EventTarget['removeEventListener'];
  readonly activeOverlayUrl: string | null;
  readonly isLocating: boolean;
  readonly isActiveLoading: boolean;
  readonly isLoadingModal: boolean;
  readonly showWindMeasurements: boolean;
  readonly toast: string | ToastPayload | null;
  setToast: (payload: string | ToastPayload | null) => void;
  setIsActiveLoading: (isLoading: boolean, modal?: boolean) => void;
  setIsLocating: (value: boolean) => void;
  setActiveOverlayUrl: (url: string | null) => void;
  setShowWindMeasurements: (value: boolean) => void;
};

/**
 * Creates the UI state model.
 *
 * A factory instead of a class (see the module rules in `.github/copilot-instructions.md`): the
 * state lives in the closure, the event target stays an implementation detail, and the returned
 * object is the complete public API the views and controllers use.
 * @returns The UI state model.
 */
export const createUiStateModel = (): UiStateModel => {
  const emitter = new EventTarget();
  const ui: UiState = {
    activeOverlayUrl: null,
    isLocating: false,
    isActiveLoading: false,
    isLoadingModal: false,
    toast: null,
    showWindMeasurements: true
  };

  return {
    addEventListener: emitter.addEventListener.bind(emitter),
    removeEventListener: emitter.removeEventListener.bind(emitter),

    get activeOverlayUrl(): string | null { return ui.activeOverlayUrl; },
    get isLocating(): boolean { return ui.isLocating; },
    get isActiveLoading(): boolean { return ui.isActiveLoading; },
    get showWindMeasurements(): boolean { return ui.showWindMeasurements; },
    get isLoadingModal(): boolean { return ui.isLoadingModal; },
    get toast(): string | ToastPayload | null { return ui.toast; },

    setToast(payload: string | ToastPayload | null): void {
      ui.toast = payload;
      emit(emitter, EVENTS.uiToastChanged);
    },

    setIsActiveLoading(isLoading: boolean, modal = false): void {
      ui.isActiveLoading = !!isLoading;
      ui.isLoadingModal = !!modal;
      emit(emitter, EVENTS.uiLoadingChanged);
    },

    setIsLocating(value: boolean): void {
      ui.isLocating = value;
      emit(emitter, EVENTS.uiLocatingChanged);
    },

    setActiveOverlayUrl(url: string | null): void {
      ui.activeOverlayUrl = url;
      emit(emitter, EVENTS.uiOverlayUrlUpdated);
    },

    setShowWindMeasurements(value: boolean): void {
      ui.showWindMeasurements = !!value;
      emit(emitter, EVENTS.uiWindMeasurementsVisibilityChanged);
    }
  };
};

export const uiStateModel = createUiStateModel();
export default uiStateModel;
