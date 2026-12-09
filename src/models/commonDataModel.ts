import { EVENTS, emit } from '../utils/events';
import type { Station } from '../types';

/** Public API of the common data model. */
export type CommonDataModel = {
    addEventListener: EventTarget['addEventListener'];
    removeEventListener: EventTarget['removeEventListener'];
    readonly allStations: Station[];
    readonly visibleStations: Station[];
    readonly specialDataSummary: string | null;
    setAllStations: (stations: Station[] | unknown) => void;
    setVisibleStations: (stations: Station[] | unknown) => void;
    setSpecialDataSummary: (summary: string | null) => void;
};

/**
 * Creates the model that holds data shared by all providers (stations and special data).
 *
 * A factory instead of a class (see the module rules in `.github/copilot-instructions.md`); the
 * state lives in the closure and the event target stays an implementation detail.
 * @returns The common data model.
 */
export const createCommonDataModel = (): CommonDataModel => {
    const emitter = new EventTarget();
    let allStations: Station[] = [];
    let visibleStations: Station[] = [];
    let specialDataSummary: string | null = null;

    return {
        addEventListener: emitter.addEventListener.bind(emitter),
        removeEventListener: emitter.removeEventListener.bind(emitter),

        get allStations(): Station[] { return allStations; },
        get visibleStations(): Station[] { return visibleStations; },
        get specialDataSummary(): string | null { return specialDataSummary; },

        setAllStations(stations: Station[] | unknown): void {
            allStations = Array.isArray(stations) ? (stations as Station[]) : [];
            emit(emitter, EVENTS.modelAllStationsUpdated);
        },

        setVisibleStations(stations: Station[] | unknown): void {
            visibleStations = Array.isArray(stations) ? (stations as Station[]) : [];
            emit(emitter, EVENTS.modelVisibleStationsUpdated);
        },

        setSpecialDataSummary(summary: string | null): void {
            specialDataSummary = summary ?? null;
            emit(emitter, EVENTS.modelSpecialDataUpdated);
        }
    };
};

export const commonDataModel = createCommonDataModel();
export default commonDataModel;
