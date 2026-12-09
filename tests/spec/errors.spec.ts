/**
 * Tests for src/errors.ts.
 *
 * The sync pipeline tells the errors apart by `instanceof` and reads their payload fields, so both
 * the class identity and the carried detail are asserted.
 */
import { ApiMismatchError, IndexLoadError, LocationLoadError, OverlayLoadError } from '../../src/errors';

describe('sync errors', () => {
  it('keeps the name of every error', () => {
    expect(new ApiMismatchError('2.0').name).toBe('ApiMismatchError');
    expect(new IndexLoadError('boom').name).toBe('IndexLoadError');
    expect(new LocationLoadError('boom').name).toBe('LocationLoadError');
    expect(new OverlayLoadError('boom').name).toBe('OverlayLoadError');
  });

  it('stays recognisable through instanceof', () => {
    expect(new IndexLoadError('boom')).toBeInstanceOf(IndexLoadError);
    expect(new IndexLoadError('boom')).toBeInstanceOf(Error);
  });

  it('carries the server version that blocked the sync', () => {
    expect(new ApiMismatchError('2.0').version).toBe('2.0');
    expect(new ApiMismatchError().version).toBeUndefined();
  });

  it('carries the original failure detail', () => {
    expect(new IndexLoadError('index 500').detail).toBe('index 500');
    expect(new LocationLoadError('point 404').detail).toBe('point 404');
    expect(new OverlayLoadError('image timeout').detail).toBe('image timeout');
    expect(new OverlayLoadError().detail).toBeUndefined();
  });

  it('prefixes the message by error kind', () => {
    expect(new ApiMismatchError('2.0').message).toContain('API_VERSION_MISMATCH');
    expect(new IndexLoadError('x').message).toContain('INDEX_LOAD_FAILED');
    expect(new LocationLoadError('x').message).toContain('LOAD_LOCATION_FAILED');
    expect(new OverlayLoadError('x').message).toContain('OVERLAY_FETCH_FAILED');
  });
});
