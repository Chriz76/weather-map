/**
 * Tests for the provider registry in src/config.ts.
 *
 * A config typo breaks a whole model on the map, so the invariants every provider relies on are
 * asserted here instead of being discovered in the browser.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_MAP_VIEW, EXPECTED_API_VERSION, providers } from '../../src/config';

describe('provider config', () => {
  const entries = Object.entries(providers);

  it('registers at least one provider', () => {
    expect(entries.length).toBeGreaterThan(0);
  });

  it('gives every provider a point request with an endpoint and a model', () => {
    for (const [id, cfg] of entries) {
      expect(cfg.point.endpoint, id).toMatch(/^https:\/\//);
      expect(cfg.point.model, id).not.toBe('');
      expect(['hourly', 'minutely_15'], id).toContain(cfg.point.windContainer);
    }
  });

  it('declares one wind overlay per provider', () => {
    for (const [id, cfg] of entries) {
      expect(['raster', 'tiles'], id).toContain(cfg.windOverlay);
    }
  });

  it('keeps the model bounds inside the coordinate range and in the right order', () => {
    for (const [id, cfg] of entries) {
      const [[south, west], [north, east]] = cfg.modelBounds as [[number, number], [number, number]];
      expect(south, `${id} south`).toBeGreaterThanOrEqual(-90);
      expect(north, `${id} north`).toBeLessThanOrEqual(90);
      expect(south, `${id} south < north`).toBeLessThan(north);
      expect(west, `${id} west`).toBeGreaterThanOrEqual(-180);
      expect(east, `${id} east`).toBeLessThanOrEqual(180);
      expect(west, `${id} west < east`).toBeLessThan(east);
    }
  });

  it('places the default view inside the model area', () => {
    for (const [id, cfg] of entries) {
      const [[south, west], [north, east]] = cfg.modelBounds as [[number, number], [number, number]];
      expect(cfg.defaultView.lat, `${id} lat`).toBeGreaterThan(south);
      expect(cfg.defaultView.lat, `${id} lat`).toBeLessThan(north);
      expect(cfg.defaultView.lng, `${id} lng`).toBeGreaterThan(west);
      expect(cfg.defaultView.lng, `${id} lng`).toBeLessThan(east);
      expect(cfg.defaultView.zoom, `${id} zoom`).toBeGreaterThanOrEqual(0);
    }
  });

  it('publishes a parsable expected API version', () => {
    expect(EXPECTED_API_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('has a default map view', () => {
    expect(DEFAULT_MAP_VIEW.zoom).toBeGreaterThan(0);
  });
});
