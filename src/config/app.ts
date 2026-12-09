/**
 * Application-wide constants that no provider owns.
 *
 * They are plain data: nothing here depends on the DOM, on a model or on a provider.
 */

/** `api_version` an `index.json` must report before the app renders it. */
export const EXPECTED_API_VERSION = "1.1.0";

/** Key of the CARTO light basemap layer. */
export const CARTO_API_KEY = 'cb1_28i5_1_ccfb2588484de9213cc3f36f';

/** Map view used when neither storage nor the active provider supplies one. */
export const DEFAULT_MAP_VIEW = {
  lat: 48.3528,
  lng: 10.9043,
  zoom: 8,
} as const;
