import { PMTiles } from 'pmtiles';
import { logger } from '../utils/logger';
import * as tilePyramid from '../utils/wind/tilePyramid';
import { providers as providerConfig } from '../config';
import { weatherProviderModel } from '../models/weatherProviderModel';

type PmWithClose = PMTiles & { close?: () => void };
type BufferLike = { buffer: ArrayBuffer; byteOffset?: number; byteLength?: number };

/** Open archives, least recently used first (`Map` keeps insertion order). */
const pmCache = new Map<string, PmWithClose>();
/** Number of archives kept open; each one holds a header and a directory cache. */
const CACHE_LIMIT = 20;

/**
 * Session-wide cache-busting parameter.
 *
 * The raster providers publish `<timestamp>Z_dir.pmtiles` directly under their root, so the URL
 * does NOT contain the model run: a new run republishes the same path with different bytes. The
 * buster is what keeps the browser from answering range requests with the previous run's tiles.
 */
const CACHE_BUSTER = `cb=${Date.now()}`;

/**
 * Tag of the run the app currently shows, as a query parameter.
 *
 * Falls back to the current time when the index publishes no `generated_at`, and never throws: a
 * missing tag must not break the arrow layer.
 * @returns URL-encoded `g=<generated_at>` parameter value.
 */
function getGeneratedTag(): string {
  try {
    return encodeURIComponent(weatherProviderModel.modelGeneratedAt ?? String(Date.now()));
  } catch {
    return String(Date.now());
  }
}

/**
 * Appends the run tag and the cache buster to an archive URL.
 * @param resolvedUrl Absolute archive URL.
 * @returns URL with `g` and `cb` query parameters.
 */
function urlWithCacheBuster(resolvedUrl: string): string {
  const params = `g=${getGeneratedTag()}&${CACHE_BUSTER}`;
  return resolvedUrl.includes('?') ? `${resolvedUrl}&${params}` : `${resolvedUrl}?${params}`;
}

/**
 * Resolves the archive path of the active provider against its root URL.
 *
 * The arrow view passes `/<timestamp>Z_dir.pmtiles`, which is relative to the provider root.
 * @param pmUrl Archive path as handed in by the view.
 * @returns Absolute archive URL without cache parameters.
 */
function resolvePmUrl(pmUrl: string): string {
  const baseUrl = providerConfig[weatherProviderModel.getActiveProviderId()]?.baseUrl;
  return baseUrl ? tilePyramid.resolveProviderUrl(baseUrl, pmUrl) : pmUrl;
}

/**
 * Closes an archive and swallows failures.
 *
 * Closing only releases the range caches of the reader; a failure here must never break the tile
 * pipeline, so the error is dropped on purpose.
 * @param pm Archive to close, may be undefined.
 */
function closePm(pm: PmWithClose | undefined): void {
  if (!pm || typeof pm.close !== 'function') return;
  try {
    pm.close();
  } catch {
    // Ignored on purpose, see above.
  }
}

/**
 * Returns the open archive of a URL, opening and caching it on first use.
 *
 * Least recently used archives are closed once {@link CACHE_LIMIT} is exceeded. Re-inserting a
 * hit moves it to the end of the map, which is what makes the order a real LRU order.
 * @param cacheUrl Absolute archive URL including the cache parameters.
 * @returns The cached or newly created archive reader.
 */
function getPm(cacheUrl: string): PmWithClose {
  const cached = pmCache.get(cacheUrl);
  if (cached) {
    pmCache.delete(cacheUrl);
    pmCache.set(cacheUrl, cached);
    return cached;
  }

  const pm: PmWithClose = new PMTiles(cacheUrl);
  pmCache.set(cacheUrl, pm);

  while (pmCache.size > CACHE_LIMIT) {
    const oldest = pmCache.keys().next();
    if (oldest.done) break;
    closePm(pmCache.get(oldest.value));
    pmCache.delete(oldest.value);
  }

  return pm;
}

function toArrayBufferFromTileData(d: unknown): ArrayBuffer | null {
  if (d instanceof ArrayBuffer) return d;

  if (ArrayBuffer.isView(d)) {
    // `ArrayBuffer.isView` narrows `d` to `ArrayBufferView`, which already exposes
    // buffer/byteOffset/byteLength. Only the SharedArrayBuffer case needs a narrow cast.
    return new Uint8Array(d.buffer as ArrayBuffer, d.byteOffset, d.byteLength).slice().buffer;
  }

  if (d && typeof d === 'object') {
    const obj = d as Record<string, unknown>;
    if (obj.buffer instanceof ArrayBuffer) {
      const v = obj as BufferLike;
      const byteOffset = typeof v.byteOffset === 'number' ? v.byteOffset : 0;
      const byteLength = typeof v.byteLength === 'number' ? v.byteLength : v.buffer.byteLength - byteOffset;
      return new Uint8Array(v.buffer, byteOffset, byteLength).slice().buffer;
    }
  }

  return null;
}

export async function getTilePoints(
  pmUrl: string,
  z: number,
  x: number,
  y: number,
  signal?: AbortSignal
): Promise<Array<{ position: [number, number]; angle: number; speed: number }> | null> {
  const resolved = resolvePmUrl(pmUrl);
  const cacheUrl = urlWithCacheBuster(resolved);

  const maxAttempts = 2; // initial try + 1 retry
  const backoffMs = 300;

  const isNetworkError = (e: unknown): boolean => {
    if (!e) return false;
    if (e instanceof TypeError) return true;
    if (e instanceof Error && typeof e.message === 'string') {
      return /failed to fetch|networkerror|network error|timeout/i.test(e.message);
    }
    return false;
  };

  const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms));

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (signal?.aborted) return null;
    let pm: PmWithClose | undefined;
    try {
      pm = getPm(cacheUrl);
      const tileRes = await pm.getZxy(z, x, y);
      if (signal?.aborted) return null;
      if (!tileRes || tileRes.data == null) return [];

      const buffer = toArrayBufferFromTileData(tileRes.data);
      if (!buffer) return [];

      if (buffer.byteLength < 24) return [];

      const header = new Float32Array(buffer, 0, 6);
      const originLng = header[0]!;
      const originLat = header[1]!;
      const deltaLng = header[2]!;
      const deltaLat = header[3]!;
      const rows = Math.round(header[4]!);
      const cols = Math.round(header[5]!);

      const uv = new Float32Array(buffer, 24);
      const points: { position: [number, number]; angle: number; speed: number }[] = [];

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const idx = (r * cols + c) * 2;
          const u = uv[idx]!;
          const v = uv[idx + 1]!;
          if (!Number.isFinite(u) || !Number.isFinite(v)) continue;

          const lng = originLng + c * deltaLng;
          const lat = originLat - r * deltaLat;
          const angle = (Math.atan2(u, v) * 180) / Math.PI + 180;
          const speed = Math.sqrt(u * u + v * v);

          points.push({ position: [lng, lat], angle, speed });
        }
      }

      return points;
    } catch (err: unknown) {
      logger.error('[windArrowService] getTilePoints error', { err, attempt, z, x, y, url: resolved });

      // If aborted, stop and return null so TileLayer won't cache
      if (signal?.aborted) return null;

      // On network-like errors, attempt retry after closing and removing cached pm
      if (isNetworkError(err)) {
        closePm(pm);
        pmCache.delete(cacheUrl);

        if (attempt < maxAttempts) {
          // small backoff before retry
          await sleep(backoffMs);
          continue;
        }
      }

      // For non-network errors or exhausted retries, return empty array so layer can continue
      return [];
    }
  }

  return [];
}

export function disposePmtiles(pmUrl: string): void {
  const key = urlWithCacheBuster(resolvePmUrl(pmUrl));
  closePm(pmCache.get(key));
  pmCache.delete(key);
}

export function clearPmCache(): void {
  pmCache.forEach((pm) => closePm(pm));
  pmCache.clear();
}