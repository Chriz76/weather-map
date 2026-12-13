import { describe, expect, it, vi } from 'vitest';
import { longRangeModels } from '../../src/config/longRangeModels';
import { createLongRangeModel } from '../../src/models/longRangeModel';
import { EVENTS } from '../../src/utils/events';
import type { ForecastItem } from '../../src/types';

const POINT = { lat: 46.5, lng: 9.5 };
const MODELS = [...longRangeModels];

const ITEM: ForecastItem = {
  hour: '18:00',
  wind: 12.4,
  gust: 18.1,
  direction: 210,
  weatherCode: 3,
  isDay: false,
  fullKey: '20261213_1800'
};

describe('long-range model', () => {
  it('opens in the loading state and stores a series', () => {
    const model = createLongRangeModel();
    const listener = vi.fn();
    model.addEventListener(EVENTS.modelLongRangeChanged, listener);

    model.open(POINT, MODELS, 'icon');
    expect(model.isOpen).toBe(true);
    expect(model.latLng).toEqual(POINT);
    expect(model.selectedModelId).toBe('icon');
    expect(model.selectedModel?.label).toBe('ICON');
    expect(model.status).toBe('loading');

    model.setSeries('icon', [ITEM]);
    expect(model.status).toBe('ready');
    expect(model.error).toBeNull();
    expect(model.series).toEqual([ITEM]);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('ignores a response for a model the user has left', () => {
    const model = createLongRangeModel();
    model.open(POINT, MODELS, 'icon');

    model.selectModel('gfs');
    model.setSeries('icon', [ITEM]);
    model.setError('icon', 'late failure');

    expect(model.selectedModelId).toBe('gfs');
    expect(model.status).toBe('loading');
    expect(model.series).toBeNull();
    expect(model.error).toBeNull();
  });

  it('opens with an error when no model covers the point', () => {
    const model = createLongRangeModel();

    model.open(POINT, [], null);

    expect(model.status).toBe('error');
    expect(model.error).toBe('No long-range model covers this point.');
  });

  it('keeps the series when the screen is closed', () => {
    const model = createLongRangeModel();
    model.open(POINT, MODELS, 'icon');
    model.setSeries('icon', [ITEM]);

    model.close();

    expect(model.isOpen).toBe(false);
    expect(model.series).toEqual([ITEM]);
  });

  it('reports an empty series as an error', () => {
    const model = createLongRangeModel();
    model.open(POINT, MODELS, 'icon');

    model.setSeries('icon', []);

    expect(model.status).toBe('error');
    expect(model.error).toContain('no forecast');
  });
});
