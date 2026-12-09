import { IconLayer } from '@deck.gl/layers';
import { Layer, project32 } from '@deck.gl/core';
import type { LayerProps } from '@deck.gl/core';
import { Geometry, Model } from '@luma.gl/engine';
import type { ModelProps } from '@luma.gl/engine';
import type { Texture } from '@luma.gl/core';
import { windArrowStyle } from './windArrowStyle';
import { windBands } from './windBands';
import { windFieldShader } from './windFieldShader';
import * as windFieldTextures from './windFieldTextures';
import type { TileQuad } from './windTileGeometry';
import type { WindTileGrid, WindTilePoint } from '../../services/windTileService';

/**
 * deck.gl layers of the wind field: one textured quad plus one arrow layer per tile.
 *
 * Import as a namespace, e.g. `windFieldLayer.createFieldLayer(...)`.
 */

/** Opacity of the wind field, the value the former image overlay used. */
const FIELD_OPACITY = 0.55;

/** Props of one field quad. */
interface WindTileLayerProps extends LayerProps {
  /** Decoded grid of this tile. */
  data: WindTileGrid;
  /** Quad extent as [west, south, east, north]. */
  bounds: [number, number, number, number];
  /** Grid window of the payload covered by the quad (payload indices). */
  ciMin: [number, number];
  ciMax: [number, number];
  /** Opacity of the rendered wind field. */
  fieldOpacity: number;
}

/** GPU resources of one field tile. */
type WindTileLayerState = {
  model?: Model;
  texture?: Texture;
  /** Grid the current texture was built from; guards against a duplicate upload. */
  textureData?: WindTileGrid;
};

/** One tile of the wind field: a single textured quad over the tile's data extent. */
class WindTileLayer extends Layer<WindTileLayerProps> {
  static layerName = 'WindTileLayer';

  /** deck.gl types `Layer.state` as `{}`; this narrows it to what `initializeState` sets. */
  declare state: WindTileLayerState;

  /**
   * Adds the deck.gl default shader modules (projection, picking).
   *
   * `Layer.getShaders` is typed `any`, so the result is asserted once here instead of letting
   * `any` leak into the model construction.
   */
  override getShaders(): ModelProps {
    return super.getShaders({
      vs: windFieldShader.vs,
      fs: windFieldShader.fs,
      modules: [project32, windFieldShader.uniforms]
    }) as ModelProps;
  }

  override initializeState(): void {
    this.setState({
      model: this.createModel(),
      texture: windFieldTextures.createTileTexture(this.context.device, this.props.data),
      textureData: this.props.data
    });
  }

  override updateState(params: Parameters<Layer<WindTileLayerProps>['updateState']>[0]): void {
    const { props } = params;

    // New data for a layer deck.gl matched by id (e.g. after a timestamp change). Comparing
    // against `oldProps.data` alone is not enough: deck.gl runs the first `updateState` right
    // after `initializeState` with the default props as `oldProps`, so that call looks like a
    // data change and every tile would upload the very same texture twice.
    if (props.data !== this.state.textureData) {
      this.state.texture?.destroy();
      this.setState({
        texture: windFieldTextures.createTileTexture(this.context.device, props.data),
        textureData: props.data
      });
    }
  }

  override draw(): void {
    const { model, texture } = this.state;
    if (!model || !texture) return;

    const { data, ciMin, ciMax, fieldOpacity } = this.props;
    model.shaderInputs.setProps({
      windField: {
        uTexSize: [data.cols, data.rows],
        uCiMin: ciMin,
        uCiMax: ciMax,
        uOpacity: fieldOpacity,
        uMsToKn: windArrowStyle.msToKnots,
        uBands: windBands.count,
        // luma.gl routes non-numeric values to the texture bindings by name.
        uTexture: texture,
        uPalette: windFieldTextures.getPaletteTexture(this.context.device)
      }
    });
    model.draw(this.context.renderPass);
  }

  override finalizeState(): void {
    this.state.texture?.destroy();
    // Disposes the model and the attribute manager.
    super.finalizeState(this.context);
  }

  private createModel(): Model {
    const bounds = this.props.bounds;
    // Explicit triangle list: a triangle strip of four vertices only rendered one of its two
    // triangles here, which left half of every tile transparent.
    const positions = new Float32Array([
      bounds[0], bounds[1], 0,
      bounds[2], bounds[1], 0,
      bounds[2], bounds[3], 0,
      bounds[0], bounds[1], 0,
      bounds[2], bounds[3], 0,
      bounds[0], bounds[3], 0
    ]);
    // v = 0 is the northern edge, because the first payload row is the northern one.
    const texCoords = new Float32Array([0, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0]);

    return new Model(this.context.device, {
      ...this.getShaders(),
      id: this.props.id,
      isInstanced: false,
      geometry: new Geometry({
        topology: 'triangle-list',
        attributes: {
          positions: { size: 3, value: positions },
          texCoords: { size: 2, value: texCoords }
        }
      })
    });
  }
}

/**
 * Sub layer of the wind field: one textured quad over the part of the payload the tile covers.
 * @param quad Window, extent and grid resolved from the tile payload.
 * @param id Layer id.
 * @returns The field layer of this tile.
 */
export function createFieldLayer(quad: TileQuad, id: string): WindTileLayer {
  return new WindTileLayer({
    id,
    data: quad.grid,
    bounds: quad.bounds,
    ciMin: [quad.i0, quad.j0],
    ciMax: [quad.i1, quad.j1],
    fieldOpacity: FIELD_OPACITY,
    // Straight alpha blending; the field is drawn below the arrows and has no depth.
    parameters: {
      blend: true,
      blendColorOperation: 'add',
      blendColorSrcFactor: 'src-alpha',
      blendColorDstFactor: 'one-minus-src-alpha',
      blendAlphaOperation: 'add',
      blendAlphaSrcFactor: 'one',
      blendAlphaDstFactor: 'one-minus-src-alpha',
      depthWriteEnabled: false,
      depthCompare: 'always',
      cullMode: 'none'
    }
  });
}

/**
 * Builds the arrow sub layer of one tile.
 * @param points Wind nodes of the decoded tile.
 * @param id Layer id of the parent tile.
 * @returns The arrow layer of this tile.
 */
export function createArrowLayer(points: WindTilePoint[], id: string): IconLayer<WindTilePoint> {
  return new IconLayer<WindTilePoint>({
    id: `${id}-arrows`,
    data: points,
    iconAtlas: windArrowStyle.iconUrl,
    iconMapping: windArrowStyle.iconMapping,
    getIcon: () => 'arrow',
    getPosition: (point) => point.position,
    getAngle: (point) => 180 - point.angle,
    // Icons grow with the wind speed, starting at a legible minimum.
    getSize: (point) => windArrowStyle.iconSize(point.speed),
    sizeScale: windArrowStyle.sizeScale,
    sizeUnits: 'pixels',
    billboard: false,
    pickable: false
    // No transitions: deck.gl's transition readback (`getBufferSubData`) was the single largest
    // cost in the frame profile of the prototype, and the arrows only change on a new timestamp.
  });
}
