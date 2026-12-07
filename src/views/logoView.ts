import { weatherProviderModel } from '../models/weatherProviderModel';
import { D2, AROME, HRRR, RRFS, KNMI } from '../weatherProvider/providerIds';
import * as L from 'leaflet';
import type { Map as LeafletMap } from 'leaflet';

/**
 * Registers the logo control (top left): logo link plus the model selector.
 *
 * The selector is a two-row grid. Its left column holds the Europe models: the AROME/D2 pair on
 * top (same area, meant to be compared at one click) and the wide KNMI button below, whose width
 * makes the larger model area visible. The right column holds the US models stacked. All
 * buttons share one exclusive active state, so a model from either region is always the only one
 * highlighted.
 *
 * NBM is rendered but disabled: its provider is not wired up yet, and a click must
 * not switch the model - the switch handler would persist an unknown provider id and drop the
 * overlay that is currently on the map.
 *
 * @param map Leaflet map the control is added to.
 */
export function registerLogoView(map: LeafletMap): void {
  class LogoControl extends L.Control {
    constructor() {
      super({ position: 'topleft' });
    }

    onAdd(): HTMLElement {
      const container = L.DomUtil.create('div', 'logo-view');
      L.DomEvent.disableClickPropagation(container);
      L.DomEvent.disableScrollPropagation(container);

      container.innerHTML = `
        <div class="logo-view__container">
          <a href="./info" class="logo-view__link" title="Show documentation and project information">
            <img class="logo-view__icon" src="/logo.svg" alt="Wind map logo" />
          </a>

          <div class="logo-view__text-box">
            <div class="logo-view__models">
              <div class="logo-view__region logo-view__region--europe" role="group" aria-label="Europe models">
                <button type="button" class="logo-view__toggle-btn" data-provider="${AROME}" aria-pressed="false" title="AROME PI, 2.5 km, 22 h">Arome PI</button>
                <button type="button" class="logo-view__toggle-btn" data-provider="${D2}" aria-pressed="false" title="ICON-D2 RUC, 2.2 km, 24 h">D2 RUC</button>
                <button type="button" class="logo-view__toggle-btn logo-view__toggle-btn--wide" data-provider="${KNMI}" aria-pressed="false" title="KNMI Europe, 5.5 km, 28 h">Europe KNMI</button>
              </div>

              <div class="logo-view__region logo-view__region--usa" role="group" aria-label="United States models">
                <button type="button" class="logo-view__toggle-btn" data-provider="${HRRR}" aria-pressed="false" title="HRRR CONUS, 3 km, 18 h">HRRR</button>
                <button type="button" class="logo-view__toggle-btn" data-provider="${RRFS}" aria-pressed="false" title="RRFS CONUS, 3 km, 18 h">RRFS</button>
                <!-- Preview only: the NBM provider is not registered yet, so the button stays inert. -->
                <button type="button" class="logo-view__toggle-btn logo-view__toggle-btn--wide" data-provider="nbm" aria-pressed="false" disabled title="US NBM, 2.5 km, 30 h (preview, not wired yet)">US NBM</button>
              </div>
            </div>
          </div>
        </div>
      `;

      const models = container.querySelector('.logo-view__models') as HTMLElement | null;

      function updateActiveState() {
        const active = weatherProviderModel.getActiveProviderId();
        models?.querySelectorAll('.logo-view__toggle-btn').forEach((btn) => {
          const isActive = btn.getAttribute('data-provider') === active;
          btn.classList.toggle('logo-view__toggle-btn--active', isActive);
          btn.setAttribute('aria-pressed', String(isActive));
        });
      }

      if (models) {
        L.DomEvent.on(models, 'click', (ev: Event) => {
          L.DomEvent.stopPropagation(ev);
          L.DomEvent.preventDefault(ev);
          const target = ev.target as HTMLElement;
          const btn = target.closest('.logo-view__toggle-btn') as HTMLElement | null;
          if (!btn) return;
          const selected = btn.getAttribute('data-provider');
          if (!selected) return;

          window.dispatchEvent(new CustomEvent('ui:logo-provider-clicked', { detail: { providerId: selected } }));
        });
      }

      weatherProviderModel.addEventListener('model:provider-changed', updateActiveState as EventListener);

      updateActiveState();

      return container;
    }
  }

  const control = new LogoControl();
  control.addTo(map);
  map.logoViewControl = control;
}
