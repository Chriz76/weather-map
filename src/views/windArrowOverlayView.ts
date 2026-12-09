import { IconLayer } from '@deck.gl/layers';
import { EVENTS, on } from '../utils/events';
import type { IconLayerProps } from '@deck.gl/layers';
import { TileLayer } from '@deck.gl/geo-layers';
import type { Map as LeafletMap } from 'leaflet';
import { LeafletDeckOverlay } from '../utils/leafletDeckOverlay';
import { providers } from '../config';
import { getTilePoints } from '../services/windArrowService';
import { weatherProviderModel } from '../models/weatherProviderModel';
import { logger } from '../utils/logger';
import * as webgl from '../utils/webgl';
import { windArrowStyle } from '../utils/windArrowStyle';

let overlayInstance: LeafletDeckOverlay | null = null;

/**
 * Whether this view currently owns arrow layers.
 *
 * Only the raster providers publish the PMTiles archive this view draws. For a tile provider
 * (`windOverlay: 'tiles'`) the timestamp events still arrive - every timeline move and every
 * index poll - so clearing unconditionally would re-log the same stand-down on each of them.
 */
let hasArrowLayers = false;

/** One arrow sample of a decoded tile. */
type WindPoint = { position: [number, number]; angle: number; speed: number };

/**
 * Narrows the payload deck.gl hands to a sub layer to the arrow samples this layer can draw.
 *
 * The sub layer props are typed loosely, so the guard runs once per render instead of a cast at
 * every accessor.
 * @param value Payload of the tile.
 * @returns The valid samples, or an empty list for an unexpected payload.
 */
function toWindPoints(value: unknown): WindPoint[] {
  if (!Array.isArray(value)) return [];

  return value.filter((entry): entry is WindPoint => {
    if (typeof entry !== 'object' || entry === null) return false;
    const candidate = entry as Record<string, unknown>;
    const position = candidate.position;
    return Array.isArray(position)
      && position.length === 2
      && typeof position[0] === 'number'
      && typeof position[1] === 'number'
      && typeof candidate.angle === 'number'
      && typeof candidate.speed === 'number';
  });
}

/**
 * Removes all currently rendered arrow layers so no stale arrows remain visible.
 * Emptying the layer set makes deck.gl finalize the previous tile layer, so the next
 * `setPmtilesUrl` call builds a fresh layer with a clean tile cache.
 * @param reason Short description used for diagnostic logging.
 */
function clearArrows(reason: string): void {
  if (!overlayInstance || !hasArrowLayers) return;
  logger.debug('[windArrowOverlayView] clearing arrow layers', { reason });
  hasArrowLayers = false;
  try {
    overlayInstance.setLayers([]);
  } catch {
    // deck.gl rejects layer updates while it is tearing down; the next setLayers call re-applies.
  }
}

function createTileLayer(pmUrl: string) {
  return new TileLayer({
    // Keep the id stable so deck.gl reuses the layer and animates its transitions.
    id: 'wind-arrow-tile-layer',

    // A new archive URL has to invalidate the tile cache: this is what makes deck.gl re-run
    // `getTileData` for the new timestamp.
    updateTriggers: {
      getTileData: [pmUrl]
    },

    minZoom: 0,
    maxZoom: 8,
    tileSize: 256,
    zoomOffset: -3,
    extent: [-180, -85.051129, 180, 85.051129],
    // Reduce burst of parallel requests during fast interactions
    maxRequests: 6,
    debounceTime: 80,
    refinementStrategy: 'best-available',

    getTileData: async ({ index: { x, y, z }, signal }: { index: { x: number; y: number; z: number }; signal?: AbortSignal }) => {
      try {
        logger.debug('[windArrowOverlayView] getTileData (delegated)', { pmUrl, z, x, y });
        return await getTilePoints(pmUrl, z, x, y, signal);
      } catch (err) {
        logger.error('[windArrowOverlayView] getTileData error', err);
        return [];
      }
    },

    renderSubLayers: (props: unknown) => {
      const data = toWindPoints((props as { data?: unknown }).data);
      // The sub layer props are typed with `unknown` data, while the accessors below are written
      // against {@link WindPoint}; one cast here types all three of them.
      const iconLayerProps = props as Partial<IconLayerProps<WindPoint>>;

      return new IconLayer<WindPoint>(iconLayerProps, {
        data,
        iconAtlas: windArrowStyle.iconUrl,
        iconMapping: windArrowStyle.iconMapping,
        getIcon: () => 'arrow',
        getPosition: (point: WindPoint) => point.position,
        getAngle: (point: WindPoint) => 180 - point.angle,
        getSize: (point: WindPoint) => windArrowStyle.iconSize(point.speed),

        // Sub layer triggers, so the accessors are re-read for a new archive.
        updateTriggers: {
          getPosition: [pmUrl],
          getAngle: [pmUrl],
          getSize: [pmUrl]
        },

        // Soft animation of the arrows when the archive changes (in ms).
        transitions: {
          getAngle: 300,
          getSize: 300
        },

        sizeScale: windArrowStyle.sizeScale,
        sizeUnits: 'pixels',
        billboard: false,
        pickable: false
      });
    }
  });
}

export interface IWindArrowOverlayView {
  init: (map: LeafletMap) => void;
  setPmtilesUrl?: (pmUrl: string) => void;
}

export const windArrowOverlayView: IWindArrowOverlayView = {
  init(map: LeafletMap) {
    if (overlayInstance) return;

    // Without WebGL2 deck.gl cannot create a GPU device. Skip the overlay entirely so the
    // map and all other layers keep working and only the wind arrows are missing.
    if (!webgl.isWebGL2Supported()) {
      logger.warn('[windArrowOverlayView] WebGL2 not supported - wind arrow overlay disabled');
      return;
    }

    try {
      overlayInstance = new LeafletDeckOverlay({ className: 'wind-arrow-deck-overlay', zIndex: '510' });
      overlayInstance.addTo(map);

      on(weatherProviderModel, EVENTS.modelTimestampIndexUpdated, () => {
        // Only the image providers publish the PMTiles archive this view reads. A tile provider
        // draws its own field and arrows (`windTileOverlayView`), so this one stays empty.
        if (providers[weatherProviderModel.getActiveProviderId()]?.windOverlay !== 'raster') {
          clearArrows('provider does not use the archive overlay');
          return;
        }

        const ts = weatherProviderModel.activeTimestamp;
        if (!ts) return;
        const pmUrl = `/${ts}Z_dir.pmtiles`;
        logger.debug('[windArrowOverlayView] model:timestamp-index-updated', { timestamp: ts, url: pmUrl });
        windArrowOverlayView.setPmtilesUrl?.(pmUrl);
      });

      // On provider switch, drop the arrows of the previous provider. They stay hidden until
      // the new provider's tiles are loaded and `model:timestamp-index-updated` fires again.
      on(weatherProviderModel, EVENTS.modelProviderChanged, () => {
        clearArrows('provider changed');
      });
    } catch (err: unknown) {
      // Graceful degradation: a missing GPU device must not break the rest of the app.
      logger.warn('[windArrowOverlayView] deck overlay initialization failed - wind arrows disabled', err);
      overlayInstance = null;
    }
  },

  setPmtilesUrl(pmUrl: string) {
    if (!pmUrl || !overlayInstance) return;

    logger.debug('[windArrowOverlayView] setPmtilesUrl', pmUrl);

    const tileLayer = createTileLayer(pmUrl);
    overlayInstance.setLayers([tileLayer]);
    hasArrowLayers = true;
  }
};