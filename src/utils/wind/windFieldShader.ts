import type { ShaderModule } from '@luma.gl/shadertools';
import { windBands } from './windBands';

/**
 * GLSL sources and uniform block of the wind field shader.
 *
 * Import as a namespace so call sites stay explicit, e.g. `windFieldShader.vs`. The band lookup
 * is generated from the shared band table (`windBands`), so palette, legend and shader cannot
 * drift apart.
 */

const UNIFORM_BLOCK = `\
layout(std140) uniform windFieldUniforms {
  vec2 uTexSize;
  vec2 uCiMin;
  vec2 uCiMax;
  float uOpacity;
  float uMsToKn;
  float uBands;
} windField;
`;

/**
 * Uniform block of the field shader. The samplers stay in the fragment shader, because luma.gl
 * resolves plain (non block) uniforms and bindings by name.
 */
const UNIFORMS: ShaderModule = {
  name: 'windField',
  vs: UNIFORM_BLOCK,
  fs: UNIFORM_BLOCK,
  uniformTypes: {
    uTexSize: 'vec2<f32>',
    uCiMin: 'vec2<f32>',
    uCiMax: 'vec2<f32>',
    uOpacity: 'f32',
    uMsToKn: 'f32',
    uBands: 'f32'
  }
};

const VERTEX_SHADER = `#version 300 es
#define SHADER_NAME wind-field-vertex-shader

in vec3 positions;
in vec2 texCoords;

out vec2 vTexCoord;

void main(void) {
  geometry.worldPosition = positions;
  vec4 commonPosition;
  gl_Position = project_position_to_clipspace(positions, vec3(0.0), vec3(0.0), commonPosition);
  vTexCoord = texCoords;
}
`;

const FRAGMENT_SHADER = `#version 300 es
#define SHADER_NAME wind-field-fragment-shader

#ifdef GL_ES
precision highp float;
#endif

uniform sampler2D uTexture;
uniform sampler2D uPalette;

in vec2 vTexCoord;
out vec4 fragColor;

// Band boundaries are generated from the shared band table in utils/wind/windBands, so the palette,
// the forecast table and this lookup cannot drift apart.
${windBands.bandRangeGlsl()}

vec3 bandColor(float band) {
  return texture(uPalette, vec2((band + 0.5) / windField.uBands, 0.5)).rgb;
}

void main(void) {
  // vTexCoord runs 0..1 over the tile, the grid window says which part of the payload
  // belongs to it (integer values are data nodes, so the taps below blend the neighbours).
  vec2 ci = mix(windField.uCiMin, windField.uCiMax, vTexCoord);

  // Manual bilinear reconstruction. The payload is uploaded as RGBA16F and the hardware
  // filtering of that format is not reliable here: the sample comes back nearest, which
  // turns the field into flat cell blocks and makes the band contour follow the payload
  // grid (the visible stair steps). Four explicit taps on the surrounding texel centres,
  // weighted by the fractional position, reconstruct the interpolation.
  vec2 base = floor(ci);
  vec2 frac = ci - base;
  vec2 uvA = (base + 0.5) / windField.uTexSize;
  vec2 uvB = (base + 1.5) / windField.uTexSize;
  vec4 sample00 = texture(uTexture, vec2(uvA.x, uvA.y));
  vec4 sample10 = texture(uTexture, vec2(uvB.x, uvA.y));
  vec4 sample01 = texture(uTexture, vec2(uvA.x, uvB.y));
  vec4 sample11 = texture(uTexture, vec2(uvB.x, uvB.y));
  vec4 fieldSample = mix(
      mix(sample00, sample10, frac.x),
      mix(sample01, sample11, frac.x),
      frac.y
  );

  float coverage = clamp(fieldSample.b, 0.0, 1.0);
  vec2 uvWind = fieldSample.rg / max(coverage, 1e-5);
  float kn = length(uvWind) * windField.uMsToKn;

  // Guard against NaN/garbage without leaving the uniform control flow that fwidth()
  // below needs: an overflowed half float would turn the band maths into NaN, which
  // drivers paint as flat grey patches.
  bool usable = (kn >= 0.0) && (kn <= 1000.0) && (coverage > 1e-4);
  kn = usable ? kn : 0.0;

  float lo, hi, band;
  bandRange(kn, lo, hi, band);

  // Continuous band coordinate: it hits the next integer exactly at every boundary, so
  // fwidth() stays correct even in a pixel quad spanning the boundary.
  float bandC = band + (kn - lo) / (hi - lo);

  // Hard band edges with a one-pixel transition, matching the legend swatches.
  float delta = fwidth(bandC) * 0.75;
  float position = fract(bandC);
  float edge = smoothstep(1.0 - delta, 1.0 + delta, position);
  vec3 finalColor = mix(bandColor(band), bandColor(min(band + 1.0, windField.uBands - 1.0)), edge);

  fragColor = vec4(finalColor, windField.uOpacity * coverage);
}
`;

export const windFieldShader = {
  /** Vertex shader: one quad per tile, texture coordinates carried to the fragment stage. */
  vs: VERTEX_SHADER,
  /** Fragment shader: bilinear u/v reconstruction plus the band colour ramp. */
  fs: FRAGMENT_SHADER,
  /** Uniform block shared by both stages. */
  uniforms: UNIFORMS
} as const;
