import { TileLayer } from '@deck.gl/geo-layers';
import { EVENTS, on } from '../utils/events';
import type { Map as LeafletMap } from 'leaflet';
import { LeafletDeckOverlay } from './leafletDeckOverlay';
import { providers } from '../config';
import { weatherProviderModel } from '../models/weatherProviderModel';
import * as windTileService from '../services/windTileService';
import * as windTileGeometry from '../utils/wind/windTileGeometry';
import * as windFieldLayer from '../utils/wind/windFieldLayer';
import * as tilePyramid from '../utils/wind/tilePyramid';
import * as webgl from '../utils/webgl';
import { logger } from '../utils/logger';
import type { TileCoverage } from '../types';

/**
 * Wind overlay for providers whose field is published as a static tile pyramid.
 *
 * The archive-based overlay (`windArrowOverlayView`) stays untouched and keeps serving D2 and
 * Arome; this view only mounts layers while a provider with `windOverlay: 'tiles'` is active.
 */

let overlayInstance: LeafletDeckOverlay | null = null;

/**
 * Identity of the tileset currently applied (URL template plus archive zoom). The model emits
 * several metadata events per index sync, and every one of them would otherwise rebuild the
 * layer and drop its tile cache.
 */
let appliedTilesetKey: string | null = null;

/**
 * Pixel width deck.gl draws a tile at.
 *
 * The pyramid is self-similar (nodes double per level), so at 1024 px one node is ~9 px on every
 * level the archive stores. {@link TILE_ZOOM_OFFSET} then makes the tileset pick the finest level
 * one map zoom earlier.
 */
const TILE_SIZE = 1024;
const TILE_MIN_ZOOM = 0;
/** Detail bias of the tileset, in zoom levels (see `Tileset2D.getTileIndices`). */
const TILE_ZOOM_OFFSET = 1;
/** Tile requests in flight; bounds how fast a new timestamp fills in. */
const TILE_MAX_REQUESTS = 6;
const TILE_EXTENT: [number, number, number, number] = [-180, -85.051129, 180, 85.051129];

/**
 * Node step between arrows on the finest level of the archive.
 *
 * The tileset moves one level per zoom step (up to two levels above the archive), and the tiles of
 * those levels cover a smaller area each, so the step doubles with the offset to keep the on-screen
 * spacing constant.
 */
const ARROW_STRIDE_BASE = 4 * Math.pow(2, TILE_ZOOM_OFFSET);

/**
 * Lattice anchor of the active pyramid: south-west corner of the index `bounds` block.
 *
 * Deliberately taken from the index only, with no config fallback: the tile document and its
 * bounds come from the same run, so a bounds mismatch is visible instead of hiding behind a
 * duplicated config value. Every archive node sits at `anchor + k * delta`, so the arrow phase
 * has to be derived from it; a per-tile phase would jump at tile borders.
 * @returns Anchor in degrees, or null when the index publishes no bounds.
 */
function getGridAnchor(): windTileService.WindGridAnchor | null {
  const bounds = weatherProviderModel.windTileBounds;
  return bounds ? { lng: bounds.west, lat: bounds.south } : null;
}

/** Removes the current tiles so nothing of the previous provider or timestamp stays visible. */
function clearLayers(reason: string): void {
  if (!overlayInstance) return;
  logger.debug('[windTileOverlayView] clearing wind tiles', { reason });
  try {
    overlayInstance.setLayers([]);
  } catch {
    // deck.gl rejects layer updates while it is tearing down; the next apply re-creates them.
  }
}

/* -------------------------------------------------------------------------
 *  Wind field
 *
 *  The GPU parts live in `utils/windFieldShader` (GLSL), `utils/windFieldTextures` (RGBA16F
 *  payload + palette) and `utils/wind/windFieldLayer` (deck.gl layers); this module owns the tileset
 *  and its wiring to the model events.
 * ------------------------------------------------------------------------- */

/* -------------------------------------------------------------------------
 *  Tileset
 * ------------------------------------------------------------------------- */

/**
 * Builds the tile layer of one timestamp.
 *
 * The tileset subdivides up to two levels above the archive, so the requested tile is mapped onto
 * the finest stored level: the level difference shifts the index down with it, otherwise the wrong
 * tile would be read. Each sub layer then draws only the part of that payload its tile covers (see
 * {@link resolveTileQuad}).
 *
 * `getTileData` is the only update trigger: a new timestamp reloads the tiles, and nothing else
 * ever invalidates one that is already cached. A zoom therefore builds the next level's tiles
 * while the cached ones keep their sub layers - no rebuild, no module state.
 * @param urlTemplate Absolute tile URL template of the active timestamp.
 * @param archiveMaxZoom Finest level the pyramid stores.
 * @param coverage Tiles the run really stores, or null when the index has no coverage block.
 * @param format Payload encoding of the pyramid.
 * @param anchor Lattice anchor of the archive.
 */
function createWindTileLayer(
  urlTemplate: string,
  archiveMaxZoom: number,
  coverage: TileCoverage | null,
  format: windTileService.WindTileFormat,
  anchor: windTileService.WindGridAnchor
): TileLayer<windTileService.WindTileGrid | null> {
  return new TileLayer<windTileService.WindTileGrid | null>({
    id: 'wind-tile-layer',
    minZoom: TILE_MIN_ZOOM,
    // Two levels above the archive, until the arrows would be one node apart.
    maxZoom: archiveMaxZoom + 2,
    zoomOffset: TILE_ZOOM_OFFSET,
    tileSize: TILE_SIZE,
    extent: TILE_EXTENT,
    maxRequests: TILE_MAX_REQUESTS,
    refinementStrategy: 'best-available',
    // A new run means a new URL, and only a new URL means new tiles.
    updateTriggers: { getTileData: [urlTemplate] },
    getTileData: async ({ index, signal }) => {
      const dz = Math.max(0, index.z - archiveMaxZoom);
      const archiveZ = index.z - dz;
      const archiveX = index.x >> dz;
      const archiveY = index.y >> dz;

      logger.debug('[windTileOverlayView] getTileData', { z: index.z, x: index.x, y: index.y, archiveZ, archiveX, archiveY });

      if (!tilePyramid.isTileCovered(coverage, archiveZ, archiveX, archiveY)) {
        logger.debug('[windTileOverlayView] tile outside coverage', { archiveZ, archiveX, archiveY });
        return null;
      }
      return await windTileService.getTileGrid(urlTemplate, archiveZ, archiveX, archiveY, signal, format);
    },
    renderSubLayers: (props) => {
      const quad = windTileGeometry.resolveTileQuad(props.data, props.tile);
      if (!quad) {
        // A null quad means "nothing to draw here": a missing tile, or a payload this build
        // cannot place. Logged because it is otherwise indistinguishable from a blank overlay.
        logger.debug('[windTileOverlayView] no quad for tile', { id: props.id, hasData: props.data !== null });
        return null;
      }

      const stride = windTileGeometry.arrowStride(props.tile.index.z, archiveMaxZoom, ARROW_STRIDE_BASE);
      const points = windTileService.gridToPoints(quad.grid, stride, anchor, {
        colMin: quad.i0,
        colMax: quad.i1,
        rowMin: quad.j0,
        rowMax: quad.j1
      });

      // Stable ids: both sub layers are only ever built from this tile's payload, so deck.gl
      // updates their attributes instead of building new layers.
      return [
        windFieldLayer.createFieldLayer(quad, `${props.id}-field`),
        windFieldLayer.createArrowLayer(points, `${props.id}-arrows`)
      ];
    }
  });
}

/**
 * Applies the tileset of the active provider and timestamp.
 *
 * No-op for providers without a tile pyramid, when the index carries no pyramid metadata, or
 * when the pyramid uses a payload layout this client cannot decode.
 */
function applyActiveTiles(): void {
  if (!overlayInstance) return;

  const cfg = providers[weatherProviderModel.getActiveProviderId()];
  if (cfg?.windOverlay !== 'tiles') {
    appliedTilesetKey = null;
    clearLayers('provider has no tile pyramid');
    return;
  }

  const template = weatherProviderModel.windTilesUrlTemplate;
  const timestamp = weatherProviderModel.activeTimestamp;
  if (!template || !timestamp) {
    appliedTilesetKey = null;
    clearLayers('no tile metadata for the active provider');
    return;
  }

  const format = weatherProviderModel.windTileFormat;
  if (!windTileService.isSupportedFormat(format?.id)) {
    logger.warn('[windTileOverlayView] unsupported tile payload format - wind tiles disabled', { formatId: format?.id });
    appliedTilesetKey = null;
    clearLayers('unsupported tile payload format');
    return;
  }

  // The index owns the grid anchor; without its `bounds` block there is nothing to align to.
  const anchor = getGridAnchor();
  if (!anchor) {
    logger.warn('[windTileOverlayView] index publishes no bounds - wind tiles disabled');
    appliedTilesetKey = null;
    clearLayers('index has no bounds for the grid anchor');
    return;
  }

  const urlTemplate = tilePyramid.buildTileUrlTemplate(
    cfg.baseUrl,
    template,
    tilePyramid.tileFolderTimestamp(timestamp)
  );
  const archiveMaxZoom = weatherProviderModel.windPyramid?.max_zoom ?? 7;
  const tilesetKey = `${urlTemplate}|${archiveMaxZoom}`;
  if (tilesetKey === appliedTilesetKey) return;

  const tileFormat: windTileService.WindTileFormat = {
    scale: format?.scale ?? 0.05,
    sentinel: format?.sentinel ?? -20000
  };

  logger.debug('[windTileOverlayView] applying wind tiles', { urlTemplate, archiveMaxZoom });
  overlayInstance.setLayers([
    createWindTileLayer(
      urlTemplate,
      archiveMaxZoom,
      weatherProviderModel.windTileCoverage,
      tileFormat,
      anchor
    )
  ]);
  appliedTilesetKey = tilesetKey;
}

export interface IWindTileOverlayView {
  init: (map: LeafletMap) => void;
}

export const windTileOverlayView: IWindTileOverlayView = {
  init(map: LeafletMap) {
    if (overlayInstance) return;

    if (!webgl.isWebGL2Supported()) {
      logger.warn('[windTileOverlayView] WebGL2 not supported - wind tile overlay disabled');
      return;
    }

    try {
      overlayInstance = new LeafletDeckOverlay({ className: 'wind-tile-deck-overlay', zIndex: '510' });
      overlayInstance.addTo(map);

      // A switch drops the previous provider's tiles; the new metadata follows with the sync.
      on(weatherProviderModel, EVENTS.modelProviderChanged, () => {
        appliedTilesetKey = null;
        clearLayers('provider changed');
        applyActiveTiles();
      });

      // The timestamp is part of the tile URL, the coverage and format are not: both events only
      // rebuild when the resulting tileset really differs (see `appliedTilesetKey`).
      on(weatherProviderModel, EVENTS.modelTimestampIndexUpdated, () => {
        applyActiveTiles();
      });
      on(weatherProviderModel, EVENTS.modelMetadataUpdated, () => {
        applyActiveTiles();
      });

      applyActiveTiles();
    } catch (err: unknown) {
      // Graceful degradation: a missing GPU device must not break the rest of the app.
      logger.warn('[windTileOverlayView] deck overlay initialization failed - wind tiles disabled', err);
      overlayInstance = null;
    }
  }
};
