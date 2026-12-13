import { describe, expect, it } from 'vitest';
import { longRangeModels } from '../../src/config/longRangeModels';
import { AROME, D2, HRRR, RRFS } from '../../src/config/providerIds';
import {
  availableLongRangeModels,
  defaultLongRangeModel
} from '../../src/utils/geo/longRangeAvailability';

const ALPS = { lat: 46.5, lng: 9.5 };
const NEW_YORK = { lat: 40.7, lng: -74 };

describe('long-range availability', () => {
  it('offers the ICON family and global models in Central Europe', () => {
    const ids = availableLongRangeModels(ALPS).map((model) => model.id);

    expect(ids).toEqual(expect.arrayContaining(['icon-d2', 'icon-eu', 'icon', 'ecmwf', 'gfs']));
    expect(ids).not.toContain('nbm');
    expect(ids).not.toContain('rrfs');
  });

  it('offers the CONUS models and global models in the United States', () => {
    const ids = availableLongRangeModels(NEW_YORK).map((model) => model.id);

    expect(ids).toEqual(expect.arrayContaining(['rrfs', 'nbm', 'gfs', 'ecmwf']));
    expect(ids).not.toContain('icon-d2');
    expect(ids).not.toContain('arome');
  });

  it('sorts the catalogue by horizon', () => {
    const horizons = availableLongRangeModels(ALPS).map((model) => model.horizonHours);

    expect([...horizons].sort((a, b) => a - b)).toEqual(horizons);
  });

  it('defaults to the longest model of the map provider family', () => {
    const alpsModels = availableLongRangeModels(ALPS);
    const usModels = availableLongRangeModels(NEW_YORK);

    expect(defaultLongRangeModel(D2, alpsModels)?.id).toBe('icon');
    expect(defaultLongRangeModel(AROME, alpsModels)?.id).toBe('arpege');
    expect(defaultLongRangeModel(HRRR, usModels)?.id).toBe('nbm');
    expect(defaultLongRangeModel(RRFS, usModels)?.id).toBe('nbm');
  });

  it('falls back to the longest model when the family is not available', () => {
    const models = availableLongRangeModels(NEW_YORK);

    expect(defaultLongRangeModel(D2, models)?.id).toBe('gfs');
    expect(defaultLongRangeModel('unknown-provider', [])).toBeNull();
  });

  it('exposes the regular models, not the rapid-update variants', () => {
    const ids = longRangeModels.map((model) => model.id);

    expect(ids).not.toContain('icon-d2-ruc');
    expect(ids).not.toContain('arome-pi');
  });
});
