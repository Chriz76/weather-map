/**
 * TODO: only a load smoke test - the deck.gl layer and the RGBA16F textures need a WebGL2 device,
 * which the test environment does not provide. Rendering is verified in the browser.
 *
 * Tests for src/utils/wind/windFieldLayer.ts and src/utils/wind/windFieldTextures.ts.
 */
import * as windFieldLayer from '../../src/utils/wind/windFieldLayer';
import * as windFieldTextures from '../../src/utils/wind/windFieldTextures';

describe('wind field render modules', () => {
  it('expose the layer factories', () => {
    expect(typeof windFieldLayer.createFieldLayer).toBe('function');
    expect(typeof windFieldLayer.createArrowLayer).toBe('function');
  });

  it('expose the texture helpers', () => {
    expect(typeof windFieldTextures.createTileTexture).toBe('function');
    expect(typeof windFieldTextures.getPaletteTexture).toBe('function');
  });
});
