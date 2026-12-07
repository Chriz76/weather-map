import { providers } from '../config';

export interface InitialUrlParams {
  providerId: string | null;
  location: { lat: number; lng: number } | null;
  hadParams: boolean;
}

/**
 * Accepts a provider id only when `config.providers` knows it.
 *
 * Derived from the registry, so a model added to the config is linkable without touching this
 * parser; an unknown id is dropped instead of switching the app to a provider without data.
 * @param value Raw `model` query parameter.
 * @returns The id when it is registered, otherwise null.
 */
export function normalizeProviderId(value: string | null): string | null {
  if (!value) return null;
  return providers[value] === undefined ? null : value;
}

export function parseUrlParams(): InitialUrlParams {
  const urlParams = new URLSearchParams(window.location.search);
  const rawModel = urlParams.get('model');
  const providerId = normalizeProviderId(rawModel);

  const latParam = urlParams.get('lat');
  const lonParam = urlParams.get('lon');
  let location = null;
  if (latParam && lonParam) {
    const lat = parseFloat(latParam);
    const lng = parseFloat(lonParam);
    if (!isNaN(lat) && !isNaN(lng)) {
      location = { lat, lng };
    }
  }

  return {
    providerId,
    location,
    hadParams: Boolean(window.location.search),
  };
}

export function cleanUrlHistory(): void {
  if (window.location.search) {
    const params = new URLSearchParams(window.location.search);
    params.delete('model');
    params.delete('lat');
    params.delete('lon');
    const search = params.toString();
    const cleanUrl = window.location.pathname + (search ? `?${search}` : '') + window.location.hash;
    window.history.replaceState({}, document.title, cleanUrl);
  }
}
