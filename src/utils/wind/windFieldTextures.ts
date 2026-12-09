import type { Device, Texture } from '@luma.gl/core';
import { windBands } from './windBands';
import type { WindTileGrid } from '../../services/windTileService';

/**
 * GPU textures of the wind field.
 *
 * Each tile payload is uploaded as a premultiplied RGBA16F texture (rg = u/v, b = coverage); the
 * palette is a single row of band colours shared by every tile. Import as a namespace, e.g.
 * `windFieldTextures.createTileTexture(...)`.
 */

const FLOAT_ONE = new Float32Array(1);
const FLOAT_ONE_BITS = new Int32Array(FLOAT_ONE.buffer);
/** 1.0 as IEEE binary16 bit pattern. */
const HALF_ONE = 0x3c00;

let paletteTexture: Texture | null = null;
let paletteDevice: Device | null = null;

/**
 * Converts a float32 value into its IEEE binary16 bit pattern (round to nearest).
 *
 * RGBA16F keeps the payload small enough to upload per tile, and its values are exact enough for
 * the shader's fp32 interpolation.
 * @param value Value to convert.
 * @returns The binary16 bit pattern.
 */
function toHalf(value: number): number {
  FLOAT_ONE[0] = value;
  const bits32 = FLOAT_ONE_BITS[0]!;
  let bits = (bits32 >> 16) & 0x8000;
  let mantissa = (bits32 >> 12) & 0x07ff;
  const exponent = (bits32 >> 23) & 0xff;

  if (exponent < 103) return bits; // too small for a half float -> zero
  if (exponent > 142) { // inf / NaN
    return bits | 0x7c00 | ((exponent === 255 && (bits32 & 0x007fffff) !== 0) ? 1 : 0);
  }
  if (exponent < 113) { // subnormal
    mantissa |= 0x0800;
    return bits | ((mantissa >> (114 - exponent)) + ((mantissa >> (113 - exponent)) & 1));
  }

  bits |= ((exponent - 112) << 10) | (mantissa >> 1);
  return bits + (mantissa & 1);
}

/**
 * Shared palette texture (one texel per band) for all tiles.
 *
 * Recreated when the deck.gl device changes, e.g. after the overlay was re-added.
 * @param device Device that will sample the palette.
 * @returns The palette texture of the active device.
 */
export function getPaletteTexture(device: Device): Texture {
  if (paletteTexture && paletteDevice === device) return paletteTexture;

  const data = windBands.paletteData();

  paletteTexture = device.createTexture({
    width: windBands.count,
    height: 1,
    format: 'rgba8unorm',
    data,
    sampler: {
      minFilter: 'linear',
      magFilter: 'linear',
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge'
    }
  });
  paletteDevice = device;
  return paletteTexture;
}

/**
 * Uploads one decoded tile grid as a premultiplied RGBA16F texture.
 *
 * Masked nodes get coverage 0 and therefore contribute nothing to the filtered value.
 * @param device Device that will sample the texture.
 * @param grid Decoded tile grid.
 * @returns The texture of this tile.
 */
export function createTileTexture(device: Device, grid: WindTileGrid): Texture {
  const { cols, rows, uv } = grid;
  const half = new Uint16Array(cols * rows * 4);

  for (let row = 0; row < rows; row++) {
    const rowOffset = row * cols * 4;
    for (let col = 0; col < cols; col++) {
      const source = (row * cols + col) * 2;
      const u = uv[source];
      const v = uv[source + 1];
      const valid = u !== undefined && v !== undefined && Number.isFinite(u) && Number.isFinite(v);
      const target = rowOffset + col * 4;
      half[target] = valid ? toHalf(u) : 0;      // .r = u * coverage
      half[target + 1] = valid ? toHalf(v) : 0;  // .g = v * coverage
      half[target + 2] = valid ? HALF_ONE : 0;   // .b = coverage
      half[target + 3] = 0;
    }
  }

  return device.createTexture({
    width: cols,
    height: rows,
    format: 'rgba16float',
    data: half,
    sampler: {
      minFilter: 'linear',
      magFilter: 'linear',
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge'
    }
  });
}
