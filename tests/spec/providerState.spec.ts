/**
 * Tests for src/models/providerState.ts: the state factory and the two error helpers the UI
 * renders from.
 */
import { describe, expect, it } from 'vitest';
import { createProviderState, hasLoadError, loadErrorMessage } from '../../src/models/providerState';

describe('providerState', () => {
  it('creates an empty state with no errors and no data', () => {
    const state = createProviderState();

    expect(state.availableTimestamps).toEqual([]);
    expect(state.activeTimestampIndex).toBe(0);
    expect(state.forecast).toBeNull();
    expect(state.windTileCoverage).toBeNull();
    expect(state.lastIndexSync).toBeNull();
    expect(hasLoadError(state)).toBe(false);
    expect(loadErrorMessage(state)).toBe('');
  });

  it('creates independent instances', () => {
    const first = createProviderState();
    const second = createProviderState();
    first.availableTimestamps.push('20261209_12');

    expect(second.availableTimestamps).toEqual([]);
  });

  it('reports any single error as a load error', () => {
    const state = createProviderState();
    state.pointDataLoadError = 'point failed';

    expect(hasLoadError(state)).toBe(true);
  });

  it('combines the messages most severe first', () => {
    const state = createProviderState();
    state.overlayLoadError = 'overlay';
    state.startupError = 'startup';
    state.apiMismatchError = 'version';

    expect(loadErrorMessage(state)).toBe('version\nstartup\noverlay');
  });
});
