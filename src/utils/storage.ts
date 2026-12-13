import { logger } from './logger';

const KEYS = {
    MAP_STATE: 'ruc_map_state',
    WIND_MEASUREMENTS: 'ruc_wind_measurements',
    ACTIVE_PROVIDER: 'ruc_active_provider',
    LONG_RANGE_MODE: 'ruc_long_range_mode'
} as const;

function debounce<T extends (...args: unknown[]) => void>(func: T, delayMs = 250): (...args: Parameters<T>) => void {
    let timeoutId: number | null = null;
    return (...args: Parameters<T>): void => {
        if (timeoutId !== null) {
            clearTimeout(timeoutId);
        }
        timeoutId = window.setTimeout(() => func(...args), delayMs);
    };
}

const core = {
    set(key: string, val: unknown): void { try { localStorage.setItem(key, typeof val === 'object' ? JSON.stringify(val) : String(val)); } catch (e) { logger.error(e); } },
    get(key: string, fallback: unknown, isObj?: boolean): unknown { try { const item = localStorage.getItem(key); return item ? (isObj ? JSON.parse(item) : item) : fallback; } catch (e) { return fallback; } },
    remove(key: string): void { try { localStorage.removeItem(key); } catch (e) {} }
};

function setStorageValue(key: string, val: unknown): void {
    core.set(key, val);
}

const setDebounced = debounce((...args: unknown[]): void => setStorageValue(String(args[0]), args[1]), 300);

export const storage = {
    saveMapState(state: { lat: number; lng: number; zoom: number }): void {
        setDebounced(KEYS.MAP_STATE, state);
    },
    getMapState(fallback: { lat: number; lng: number; zoom: number }): { lat: number; lng: number; zoom: number } {
        return core.get(KEYS.MAP_STATE, fallback, true) as { lat: number; lng: number; zoom: number };
    },
    saveWindMeasurements(value: boolean): void {
        core.set(KEYS.WIND_MEASUREMENTS, !!value);
    },
    getWindMeasurements(fallback = true): boolean {
        const value = core.get(KEYS.WIND_MEASUREMENTS, fallback, false);
        if (value === 'true') return true;
        if (value === 'false') return false;
        return !!fallback;
    },
    saveActiveProvider(providerId: string | null): void {
        core.set(KEYS.ACTIVE_PROVIDER, providerId === null ? '' : String(providerId));
    },
    /**
     * Stores the table resolution of the long-range screen.
     * @param mode `compact` (04-22 in 3-hour steps) or `full` (00-24 hourly).
     */
    saveLongRangeMode(mode: 'compact' | 'full'): void {
        core.set(KEYS.LONG_RANGE_MODE, mode);
    },
    /**
     * Reads the stored table resolution of the long-range screen.
     * @param fallback Value for a first visit or unreadable storage.
     * @returns The stored mode or the fallback.
     */
    getLongRangeMode(fallback: 'compact' | 'full' = 'compact'): 'compact' | 'full' {
        const value = core.get(KEYS.LONG_RANGE_MODE, '', false);
        return value === 'full' || value === 'compact' ? value : fallback;
    },
    getActiveProvider(fallback: string): string {
        const val = core.get(KEYS.ACTIVE_PROVIDER, '', false);
        return val && typeof val === 'string' && val.length > 0 ? val : fallback;
    },
    /**
     * Reports whether the user ever picked a provider explicitly.
     *
     * `getActiveProvider` always returns its fallback, so it cannot tell a stored choice apart
     * from an empty storage. First-visit features need that distinction.
     *
     * @returns `true` when a provider id is stored.
     */
    hasActiveProvider(): boolean {
        const val = core.get(KEYS.ACTIVE_PROVIDER, '', false);
        return typeof val === 'string' && val.length > 0;
    },
    /**
     * Reports whether a map view state is stored.
     *
     * @returns `true` when the previous session left a map view behind.
     */
    hasMapState(): boolean {
        const val = core.get(KEYS.MAP_STATE, '', false);
        return typeof val === 'string' && val.length > 0;
    }
};
