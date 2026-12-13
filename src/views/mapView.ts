/* global L */
// --- src/views/mapView.ts ---
import { CARTO_API_KEY } from '../config';
import type * as Leaflet from 'leaflet';
import * as L from 'leaflet';

// Internal module variables (typed)
let mapInstance: Leaflet.Map | null = null;
let windOverlayInstance: Leaflet.ImageOverlay | null = null;

/**
 * Everything the map needs from the caller.
 *
 * The view owns the DOM and the Leaflet wiring only: which view to open, whether to fit a model
 * area and whether a raster image overlay exists are bootstrap decisions of `main`.
 */
export type MapViewOptions = {
  /** Centre and zoom to open with. */
  view: { lat: number; lng: number; zoom: number };
  /** Model area fitted on a first visit; `null` keeps the given centre. */
  fitModelBounds: Leaflet.LatLngBoundsExpression | null;
  /** Rectangle of the raster image overlay; `null` for providers without one. */
  imageBounds: Leaflet.LatLngBoundsExpression | null;
};

/**
 * Initializes the Leaflet map once and returns singleton instances.
 *
 * The options are only used on the first call; later calls return the cached instances.
 * @param options Start view, optional fit bounds and optional image rectangle.
 * @returns {{map: import('leaflet').Map | null, windOverlay: import('leaflet').ImageOverlay | null}} Map and weather overlay references.
 */
export function initMap(options: MapViewOptions): { map: Leaflet.Map | null; windOverlay: Leaflet.ImageOverlay | null } {
    if (mapInstance) return { map: mapInstance, windOverlay: windOverlayInstance };

    // 1. Ensure the map container exists and has height. If height is 0 (CSS not yet applied), apply a temporary fallback.
    const mapContainer = document.getElementById('map');
    if (!mapContainer) {
        throw new Error('Map container element with id "map" not found.');
    }
    // If the container currently has no height, apply a temporary inline height so Leaflet can initialize.
    if (mapContainer.offsetHeight === 0) {
        // Temporary fallback to make the map visible during dev until CSS/layout is settled.
        mapContainer.style.height = '500px';
    }

    // Use the Web Mercator latitude limit so Leaflet cannot pan into wrapped world copies.
    const worldBounds: L.LatLngBoundsExpression = [
        [-85.05112878, -180],
        [85.05112878, 180],
    ];

    mapInstance = L.map('map', {
        closePopupOnClick: false,
        zoomControl: false,
        maxBounds: worldBounds,
        maxBoundsViscosity: 1.0,
    }).setView([options.view.lat, options.view.lng], options.view.zoom);

    mapInstance.attributionControl.setPrefix(false);
    // First visit: show the complete model area of the active provider.
    if (options.fitModelBounds) {
        mapInstance.invalidateSize();
        mapInstance.fitBounds(options.fitModelBounds, { padding: [16, 16] });
    }

    // Add zoom controls manually at top-right
    L.control.zoom({ position: 'topright' }).addTo(mapInstance);

        // Own pane for popups outside mapPane but inside the map container: it can carry a higher
        // z-index than deck.gl, and its pixel position is resynchronised on every move.
        const mapContainerEl = mapInstance!.getContainer();
        const topPopupPane = mapInstance!.createPane('topPopupPane', mapContainerEl);
        topPopupPane.style.zIndex = '800';

        // Ensure the default popup pane is above overlays/arrows as well
        const defaultPopupPane = mapInstance!.getPanes().popupPane;
        if (defaultPopupPane) {
            defaultPopupPane.style.zIndex = '810';
        }

        // Own pane for badges, stacked between labels and popups
        const topBadgesPane = mapInstance!.getPane('topBadgesPane') || mapInstance!.createPane('topBadgesPane', mapContainerEl);
        topBadgesPane.style.zIndex = '795';
        // Badges need pointer events so marker clicks keep working
        topBadgesPane.style.pointerEvents = 'auto';

        // Own pane for labels, stacked between the overlay and the popups
        // Ensure label pane exists and is properly configured
        const topLabelPane = mapInstance!.getPane('topLabelPane') || mapInstance!.createPane('topLabelPane', mapContainerEl);
        // Put labels above overlays but below popups
        // Use 790 so it's just below `topPopupPane` (800) but above typical overlays
        topLabelPane.style.zIndex = '790';
        // Labels should not capture pointer events so map interactions still work
        topLabelPane.style.pointerEvents = 'none';

        // Keep the pixel position of topPopupPane, topBadgesPane and topLabelPane in sync with the
        // mapPane, so popups, badges and labels stay visually anchored while panning/dragging.
        const syncTopPopupPane = () => {
            const mapPanePos = L.DomUtil.getPosition(mapInstance!.getPanes().mapPane);
            const pos = mapPanePos || L.point(0, 0);
            L.DomUtil.setPosition(topPopupPane, pos);
            L.DomUtil.setPosition(topBadgesPane, pos);
            L.DomUtil.setPosition(topLabelPane, pos);
        };

        // Initial alignment
        syncTopPopupPane();

        // Keep it aligned on movement and view resets
        mapInstance!.on('move viewreset zoomAnim', syncTopPopupPane);


    // Background base layer
    L.tileLayer(`https://{s}.basemaps.cartocdn.com/light_nolabels/{z}/{x}/{y}{r}.png?key=${CARTO_API_KEY}`, {
        maxZoom: 20,
        zIndex: 1,
        tileSize: 512,
        zoomOffset: -1,
        className: 'map-redesign',
        detectRetina: true,
        noWrap: true,
        // "Info" is the first entry of the layer attribution so it uses exactly the same
        // separators and spacing as the OSM/Carto credits (the prefix slot would add " | ").
        attribution: '<a href="./info" class="map-info-link" title="Show documentation and project information">Info</a>|&copy;<a href="https://www.openstreetmap.org/copyright">osm</a>|&copy;<a href="https://carto.com/attributions">carto</a>'
    }).addTo(mapInstance);

    // Weather graphic overlay in the middle. Providers whose field is rendered from a tile
    // pyramid have no image to show here, so the caller passes no rectangle and the overlay
    // instance stays null for them.
    if (options.imageBounds) {
        windOverlayInstance = L.imageOverlay('', options.imageBounds, {
            opacity: 0.65,
            zIndex: 10
        }).addTo(mapInstance);
    }

    // Labels layer on top of everything (use synced label pane so labels stay aligned with map)
    L.tileLayer(`https://{s}.basemaps.cartocdn.com/light_only_labels/{z}/{x}/{y}{r}.png?key=${CARTO_API_KEY}`, {
        maxZoom: 20,
        zIndex: 790,
        tileSize: 512,
        zoomOffset: -1,
        pane: 'topLabelPane',
        detectRetina: true,
        noWrap: true,
    }).addTo(mapInstance);

    return { map: mapInstance, windOverlay: windOverlayInstance };
}
