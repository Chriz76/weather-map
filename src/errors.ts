/**
 * Errors the sync pipeline raises.
 *
 * They live here instead of in `controllers/actions.ts` because every layer has to tell them
 * apart: `lifecycleController` maps them onto model error slots, `main`/`mapController` react to
 * a failed location load, and `notificationView` renders whatever the model reports. A controller
 * module should not be the definition site of errors other layers import.
 *
 * Each error carries the human-readable `detail` (or `version`) so a caller never has to parse the
 * message to recover the information.
 */

/** The server publishes an `api_version` this build cannot render. */
export class ApiMismatchError extends Error {
  /** Server version that blocked the sync, when it could be read. */
  readonly version: string | undefined;

  constructor(version?: string) {
    super(`API_VERSION_MISMATCH:${version}`);
    this.name = 'ApiMismatchError';
    this.version = version;
  }
}

/** `index.json` could not be loaded or parsed. */
export class IndexLoadError extends Error {
  /** Original failure message, or undefined when the caller had none. */
  readonly detail: string | undefined;

  constructor(message?: string) {
    super(`INDEX_LOAD_FAILED: ${message}`);
    this.name = 'IndexLoadError';
    this.detail = message;
  }
}

/** The point forecast of a location could not be loaded. */
export class LocationLoadError extends Error {
  /** Original failure message, or undefined when the caller had none. */
  readonly detail: string | undefined;

  constructor(message?: string) {
    super(`LOAD_LOCATION_FAILED: ${message}`);
    this.name = 'LocationLoadError';
    this.detail = message;
  }
}

/** The raster overlay of a timestamp could not be loaded. */
export class OverlayLoadError extends Error {
  /** Original failure message, or undefined when the caller had none. */
  readonly detail: string | undefined;

  constructor(message?: string) {
    super(`OVERLAY_FETCH_FAILED: ${message}`);
    this.name = 'OverlayLoadError';
    this.detail = message;
  }
}
