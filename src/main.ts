// main.js
import 'weather-icons/css/weather-icons.min.css';
import { weatherProviderModel } from './models/weatherProviderModel';
import { storage } from './utils/storage';
import { uiStateModel } from './models/uiStateModel';
import { initMap } from './views/mapView';
import { loadingSpinnerController } from './controllers/loadingSpinnerController';

// Controller Imports
import { initLifecycleController } from './controllers/lifecycleController';
import { initMapController } from './controllers/mapController';
import { initUiController } from './controllers/uiController';
import { initLongRangeController } from './controllers/longRangeController';
import { loadWeatherDataForLocationAction } from './controllers/actions';

// Views
import { registerTimelineView } from './views/timelineView';
import { registerForecastView } from './views/forecastView';
import { initLongRangeView } from './views/longRangeView';
import { registerLegendView } from './views/legendView';
import { registerLogoView } from './views/logoView';
import { registerModelInfoView } from './views/modelInfoView';
import { registerMapOverlayView } from './views/mapOverlayView';
import { windArrowOverlayView } from './views/windArrowOverlayView';
import { windTileOverlayView } from './views/windTileOverlayView';
import { registerGpsView } from './views/gpsView';
import { registerWindToggleView } from './views/windToggleView';
import { registerShareView } from './views/shareView';
import { registerLoadingView } from './views/loadingSpinnerView';
import { registerNotificationView } from './views/notificationView';
import { registerToastView } from './views/toastView';
import { specialDataView } from './views/specialDataView';
import { parseUrlParams, cleanUrlHistory, normalizeProviderId } from './utils/url';
import * as regionUtils from './utils/geo/region';
import * as geoBounds from './utils/geo/geoBounds';
import { DEFAULT_MAP_VIEW, providers } from './config';
import { logger } from './utils/logger';

const { providerId: urlProviderId, location: urlLocation, hadParams } = parseUrlParams();
if (hadParams) cleanUrlHistory();

// Provider resolution: URL parameter > stored choice > time zone heuristic > HRRR default.
// The heuristic result is deliberately not persisted, so a first visit stays adjustable and a
// shared link always wins over the region of the device.
const hasStoredProvider = storage.hasActiveProvider();
const storedProviderId = hasStoredProvider
    ? normalizeProviderId(storage.getActiveProvider(weatherProviderModel.getActiveProviderId()))
    : null;
const useTimeZoneHeuristic = !urlProviderId && !hasStoredProvider;
const browserTimeZone = useTimeZoneHeuristic ? regionUtils.getBrowserTimeZone() : null;
const regionProviderId = useTimeZoneHeuristic ? regionUtils.resolveProviderForTimeZone(browserTimeZone) : null;
const initialProviderId = urlProviderId ?? storedProviderId ?? regionProviderId ?? weatherProviderModel.getActiveProviderId();

if (regionProviderId) {
    logger.debug('No stored provider, selected by time zone:', browserTimeZone, '->', regionProviderId);
}

// --- 1. INITIALISIERUNG ---
// Restore previously selected provider (before map init so modelBounds are correct)
if (initialProviderId !== weatherProviderModel.getActiveProviderId()) {
    weatherProviderModel.setActiveProvider(initialProviderId);
}

// Start view of the map. The model areas do not overlap, so a stored view that points outside the
// active provider is replaced by its default view; the same check also covers a stored view left
// behind by the previous provider. Nothing stored at all means a first visit: fit the whole model
// area so the user sees which region the active provider covers instead of a fixed centre.
const initialProviderCfg = providers[weatherProviderModel.getActiveProviderId()];
const providerDefaultView = initialProviderCfg?.defaultView ?? DEFAULT_MAP_VIEW;
const storedView = storage.getMapState(providerDefaultView);
const isFirstVisit = !storage.hasMapState();
const startView = initialProviderCfg && !geoBounds.isWithinBounds(initialProviderCfg.modelBounds, { lat: storedView.lat, lng: storedView.lng })
    ? providerDefaultView
    : storedView;

const { map, windOverlay } = initMap({
    view: startView,
    fitModelBounds: isFirstVisit && initialProviderCfg ? initialProviderCfg.modelBounds : null,
    imageBounds: initialProviderCfg?.windOverlay === 'raster' ? initialProviderCfg.modelBounds : null
});

if (!map) {
    throw new Error('Map initialization failed');
}

const mapNN = map as import('leaflet').Map;

// Views registrieren
registerTimelineView(mapNN);
registerForecastView(mapNN);
registerLogoView(mapNN);
registerLegendView(mapNN);
registerModelInfoView(mapNN);
registerMapOverlayView(mapNN, windOverlay);
windArrowOverlayView.init(mapNN);
windTileOverlayView.init(mapNN);
registerLoadingView();
registerNotificationView();
registerToastView();
initLongRangeView();

registerGpsView(mapNN, () => {
    uiStateModel.setIsLocating(true);
    mapNN.locate({ 
        setView: false, 
        enableHighAccuracy: true 
    });
});

registerWindToggleView(mapNN);
registerShareView(mapNN);
specialDataView.init(mapNN);

// --- 2. CONTROLLER SYSTEM START ---

async function initApp() {
    await initMapController(mapNN);
    initUiController();
    initLongRangeController();

    await initLifecycleController(mapNN);

    await loadingSpinnerController.track(async () => {
        // 1. Deep-link query parameters (see parseUrlParams)
        if (urlLocation) {
            const targetLatLng = { lat: urlLocation.lat, lng: urlLocation.lng };
            mapNN.setView(targetLatLng, 12);

            // Feeds the coordinates straight into the pipeline
            try {
                await loadWeatherDataForLocationAction(targetLatLng);
            } catch (error) {
                const errMsg = error instanceof Error ? error.message : String(error);
                weatherProviderModel.setPointDataLoadError(errMsg);
            }
        }
    });
}

initApp();
