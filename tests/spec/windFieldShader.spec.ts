/**
 * Tests for src/utils/windFieldShader.ts.
 *
 * The shader is pure string assembly, so it is testable without a GPU: it has to carry the band
 * lookup that `windBands` generates and must not hardcode the band count again.
 */
import { windBands } from '../../src/utils/wind/windBands';
import { windFieldShader } from '../../src/utils/wind/windFieldShader';

describe('windFieldShader', () => {
  it('embeds the band lookup generated from the shared table', () => {
    expect(windFieldShader.fs).toContain(windBands.bandRangeGlsl());
  });

  it('reads the band count from the uniform block instead of a literal', () => {
    expect(windFieldShader.fs).toContain('/ windField.uBands');
    expect(windFieldShader.fs).toContain('windField.uBands - 1.0');
    expect(windFieldShader.fs).not.toContain('/ 12.0');
    expect(windFieldShader.uniforms.uniformTypes).toMatchObject({ uBands: 'f32', uMsToKn: 'f32' });
  });

  it('declares the uniform block for both stages', () => {
    expect(windFieldShader.uniforms.vs).toContain('layout(std140) uniform windFieldUniforms');
    expect(windFieldShader.uniforms.fs).toBe(windFieldShader.uniforms.vs);
  });
});
