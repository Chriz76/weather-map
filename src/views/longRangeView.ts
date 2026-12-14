import * as timeUtils from '../utils/time';
import * as weatherCodes from '../utils/weatherCodes';
import { windBands } from '../utils/wind/windBands';
import * as windDirection from '../utils/wind/windDirection';
import { longRangeModel } from '../models/longRangeModel';
import { weatherProviderModel } from '../models/weatherProviderModel';
import { SHARE_ICON_SVG } from './shareView';
import { EVENTS, emit, on } from '../utils/events';
import { logger } from '../utils/logger';
import type { LongRangeModel as LongRangeModelConfig } from '../config/longRangeModels';
import type { ForecastItem, LatLng } from '../types';

/**
 * Full-screen long-range forecast.
 *
 * A native `<dialog>` in the top layer, so ESC, backdrop and focus handling come for free and no
 * Leaflet pane z-index is involved. The view renders from {@link longRangeModel} only and emits
 * request events; loading and model switching live in `controllers/longRangeController`.
 *
 * Design follows `tools/long-range-forecast-mockup.html`: a continuous wind/gust chart with the
 * weekday axis right below it, and a scrollable table whose columns are either the daytime hours
 * in 3-hour steps (default) or the whole day at hourly resolution.
 */

/** Daytime columns of the compact table view. */
const COMPACT_HOURS: readonly number[] = [4, 7, 10, 13, 16, 19, 22];

/** Chart margins in SVG units; the weekday axis below mirrors left/right. */
const MARGIN = { top: 18, right: 12, bottom: 10, left: 36 };

/** Wrap padding around the SVG, needed to align the weekday axis. */
const CHART_WRAP_PADDING = 4;

/**
 * Back arrow as an inline SVG: a text glyph (`&larr;`) sits off-centre vertically because of the
 * font's asymmetric ascent/descent, the icon box is centred by flexbox instead.
 */
const BACK_ICON_SVG = `<svg class="lr-btn__icon" xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="19" y1="12" x2="5" y2="12" /><polyline points="12 19 5 12 12 5" /></svg>`;

type DayGroup = {
  key: string;
  weekday: string;
  dayOfMonth: string;
  start: number;
  end: number;
};

type ChartLayout = {
  n: number;
  step: number;
  top: number;
  bottom: number;
  x: (index: number) => number;
  y: (value: number) => number;
};

type Elements = {
  dialog: HTMLDialogElement;
  coords: HTMLElement;
  chips: HTMLElement;
  run: HTMLElement;
  status: HTMLElement;
  when: HTMLElement;
  readout: HTMLElement;
  chartWrap: HTMLElement;
  chart: SVGSVGElement;
  tooltip: HTMLElement;
  days: HTMLElement;
  tableScroll: HTMLElement;
  table: HTMLTableElement;
  toggle: HTMLElement;
};

const TEMPLATE = `
  <div class="long-range-view__app">
    <header class="long-range-view__header">
      <div class="long-range-view__header-row">
        <button type="button" class="lr-btn" data-close>${BACK_ICON_SVG}<span>Map</span></button>
        <div class="long-range-view__titles">
          <h1 class="long-range-view__title" id="long-range-title">Point forecast</h1>
          <p class="long-range-view__coords" data-coords></p>
        </div>
        <button type="button" class="lr-share" data-share aria-label="Share this location and model" title="Share this location and model">
          ${SHARE_ICON_SVG}
          <span>Share</span>
        </button>
        <button type="button" class="lr-btn lr-btn--close" data-close aria-label="Close the long-range forecast">&#10005;</button>
      </div>
      <div class="long-range-view__header-row long-range-view__header-row--models">
        <div class="long-range-view__chips" data-chips role="group" aria-label="Forecast model"></div>
        <span class="long-range-view__run" data-run></span>
      </div>
    </header>

    <section class="lr-card lr-card--chart">
      <div class="lr-status" data-status role="status"></div>
      <div class="lr-chart-head">
        <div class="lr-legend">
          <span><i></i> Wind</span>
          <span><i class="is-gust"></i> Gusts</span>
          <span><i class="is-night"></i> Night</span>
        </div>
        <div class="lr-when" data-when></div>
        <div class="lr-readout" data-readout></div>
      </div>
      <div class="lr-chart-wrap" data-chart-wrap>
        <svg class="lr-chart" data-chart role="img" aria-label="Wind and gust forecast chart"></svg>
        <div class="lr-tooltip" data-tooltip></div>
      </div>
      <div class="lr-days" data-days role="group" aria-label="Select a day"></div>
    </section>

    <section class="lr-card lr-card--table">
      <div class="lr-table-scroll" data-table-scroll>
        <table class="lr-table" data-table></table>
      </div>
    </section>

    <footer class="long-range-view__footer">
      <button type="button" class="lr-btn lr-btn--primary" data-close>${BACK_ICON_SVG}<span>Map</span></button>
      <span class="lr-label">Detail</span>
      <div class="lr-seg" data-toggle role="group" aria-label="Table resolution">
        <button type="button" data-mode="compact" aria-pressed="true">04&ndash;22 &middot; 3 h</button>
        <button type="button" data-mode="full" aria-pressed="false">00&ndash;24 &middot; 1 h</button>
      </div>
    </footer>
  </div>
`;

let els: Elements | null = null;
let renderedModelId: string | null = null;
let wasOpen = false;
let layout: ChartLayout | null = null;
let markerLayer: SVGGElement | null = null;
let resizeTimer: number | null = null;

/**
 * Which hour the next ready render selects:
 * `map` follows the frame the map shows (screen opening), `keep` holds the hour the user picked
 * before switching the model.
 */
type PendingSelection = 'map' | 'keep' | null;

const state = {
  selectedIndex: 0,
  hoverIndex: null as number | null,
  days: [] as DayGroup[],
  visible: [] as number[],
  /** Instant of the selected hour; survives a model switch, where indexes and steps change. */
  selectedTime: null as number | null,
  pendingSelection: null as PendingSelection,
  pendingScroll: false,
  scrollAfterRender: false
};

/* ------------------------------------------------------------------ *
 * Small helpers
 * ------------------------------------------------------------------ */

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

function itemDate(item: ForecastItem): Date {
  return timeUtils.parseModelTimestamp(item.fullKey);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatCoords(point: LatLng): string {
  const lat = `${Math.abs(point.lat).toFixed(4)}\u00B0 ${point.lat >= 0 ? 'N' : 'S'}`;
  const lng = `${Math.abs(point.lng).toFixed(4)}\u00B0 ${point.lng >= 0 ? 'E' : 'W'}`;
  return `${lat} \u00B7 ${lng}`;
}

function formatKn(value: number): string {
  return value >= 10 ? String(Math.round(value)) : value.toFixed(1);
}

function compassLabel(direction: number): string {
  const names = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return names[Math.round(((direction % 360) / 22.5)) % 16] ?? '';
}

function horizonLabel(hours: number): string {
  if (hours < 48) return `${Math.round(hours)} h`;
  const days = hours / 24;
  return `${Number.isInteger(days) ? days : days.toFixed(1)} d`;
}

function timeLabel(item: ForecastItem): string {
  const date = itemDate(item);
  return `${date.toLocaleDateString([], { weekday: 'short' })} ${date.getDate()} \u00B7 ${pad2(date.getHours())}:00`;
}

function weatherIcon(item: ForecastItem): { className: string | null; description: string } {
  return {
    className: weatherCodes.getWeatherIconClass(item.weatherCode, item.isDay),
    description: weatherCodes.describeWeatherCode(item.weatherCode)
  };
}

/* ------------------------------------------------------------------ *
 * DOM setup
 * ------------------------------------------------------------------ */

function query<T extends Element>(dialog: HTMLDialogElement, selector: string): T {
  const element = dialog.querySelector<T>(selector);
  if (!element) throw new Error(`long-range view: missing ${selector}`);
  return element;
}

/**
 * Mounts the dialog once. Safe to call twice (the second call is a no-op).
 */
export function initLongRangeView(): void {
  if (els) return;

  const dialog = document.createElement('dialog');
  dialog.className = 'long-range-view';
  dialog.setAttribute('aria-labelledby', 'long-range-title');
  dialog.innerHTML = TEMPLATE;
  document.body.appendChild(dialog);

  els = {
    dialog,
    coords: query<HTMLElement>(dialog, '[data-coords]'),
    chips: query<HTMLElement>(dialog, '[data-chips]'),
    run: query<HTMLElement>(dialog, '[data-run]'),
    status: query<HTMLElement>(dialog, '[data-status]'),
    when: query<HTMLElement>(dialog, '[data-when]'),
    readout: query<HTMLElement>(dialog, '[data-readout]'),
    chartWrap: query<HTMLElement>(dialog, '[data-chart-wrap]'),
    chart: query<SVGSVGElement>(dialog, '[data-chart]'),
    tooltip: query<HTMLElement>(dialog, '[data-tooltip]'),
    days: query<HTMLElement>(dialog, '[data-days]'),
    tableScroll: query<HTMLElement>(dialog, '[data-table-scroll]'),
    table: query<HTMLTableElement>(dialog, '[data-table]'),
    toggle: query<HTMLElement>(dialog, '[data-toggle]')
  };

  dialog.querySelectorAll<HTMLButtonElement>('[data-close]').forEach((button) => {
    button.addEventListener('click', () => emit(window, EVENTS.uiLongRangeClose));
  });

  // Same request as the popup link: shares the current location and map model.
  dialog.querySelectorAll<HTMLButtonElement>('[data-share]').forEach((button) => {
    button.addEventListener('click', () => emit(window, EVENTS.uiShareRequest));
  });

  // ESC is the dialog's own `cancel` event; prevent the default close so the model drives it.
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    emit(window, EVENTS.uiLongRangeClose);
  });

  // Explicit key handler as well: `cancel` depends on the browser's modal dialog handling and
  // does not fire in every embedding (tests, some webviews).
  dialog.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    emit(window, EVENTS.uiLongRangeClose);
  });

  // A click on the backdrop hits the dialog element itself.
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) emit(window, EVENTS.uiLongRangeClose);
  });

  els.chips.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-model]');
    const modelId = button?.dataset['model'];
    if (!modelId || modelId === longRangeModel.selectedModelId) return;
    emit(window, EVENTS.uiLongRangeModelChange, { modelId });
  });

  els.days.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-day]');
    const dayIndex = Number(button?.dataset['day']);
    if (!button || !Number.isInteger(dayIndex)) return;
    const day = state.days[dayIndex];
    if (day) selectDay(day);
  });

  els.table.addEventListener('click', (event) => {
    const target = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-day], [data-index]');
    if (!target) return;
    const dayIndex = Number(target.dataset['day']);
    if (target.dataset['day'] !== undefined && Number.isInteger(dayIndex)) {
      const day = state.days[dayIndex];
      if (day) selectDay(day);
      return;
    }
    selectIndex(Number(target.dataset['index']), false);
  });

  els.toggle.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-mode]');
    const mode = button?.dataset['mode'];
    if (mode !== 'compact' && mode !== 'full') return;
    if (mode === longRangeModel.tableMode) return;
    state.scrollAfterRender = true;
    emit(window, EVENTS.uiLongRangeModeChange, { mode });
  });

  els.status.addEventListener('click', (event) => {
    if (!(event.target as HTMLElement | null)?.closest('[data-retry]')) return;
    const modelId = longRangeModel.selectedModelId;
    if (modelId) emit(window, EVENTS.uiLongRangeModelChange, { modelId });
  });

  els.chart.addEventListener('mousemove', handleChartMove);
  els.chart.addEventListener('mouseleave', handleChartLeave);
  els.chart.addEventListener('click', handleChartClick);

  window.addEventListener('resize', handleResize);
  on(longRangeModel, EVENTS.modelLongRangeChanged, render);

  render();
}

/* ------------------------------------------------------------------ *
 * Render
 * ------------------------------------------------------------------ */

function render(): void {
  const elements = els;
  if (!elements) return;

  if (!longRangeModel.isOpen) {
    wasOpen = false;
    if (elements.dialog.open) elements.dialog.close();
    return;
  }

  if (!elements.dialog.open) elements.dialog.showModal();
  elements.dialog.dataset['status'] = longRangeModel.status;
  elements.coords.textContent = longRangeModel.latLng ? formatCoords(longRangeModel.latLng) : '';
  renderChips();
  renderStatus();

  const opening = !wasOpen;
  wasOpen = true;
  if (opening) {
    state.pendingSelection = 'map';
    state.pendingScroll = true;
  } else if (longRangeModel.selectedModelId !== renderedModelId) {
    state.pendingSelection = 'keep';
    state.pendingScroll = true;
  }
  renderedModelId = longRangeModel.selectedModelId;

  if (longRangeModel.status === 'ready' && longRangeModel.series) {
    prepareData(longRangeModel.series);
    // Chart first: the weekday axis derives its width from the rendered SVG.
    renderChart();
    renderDays();
    renderTable();
    renderReadout();
    renderToggle();
    if (state.pendingScroll || state.scrollAfterRender) {
      state.pendingScroll = false;
      state.scrollAfterRender = false;
      scrollTableToNearest(state.selectedIndex, false);
    }
    return;
  }

  renderToggle();
}

function renderChips(): void {
  const elements = els;
  if (!elements) return;

  const selected = longRangeModel.selectedModel;
  elements.run.textContent = selected
    ? `${selected.resolutionKm} km \u00B7 ${horizonLabel(selected.horizonHours)}`
    : '';

  elements.chips.innerHTML = longRangeModel.models
    .map((model) => {
      const pressed = model.id === longRangeModel.selectedModelId;
      const hint = `${model.label} \u00B7 ${model.resolutionKm} km \u00B7 ${horizonLabel(model.horizonHours)}`;
      return `<button type="button" class="lr-chip" data-model="${escapeHtml(model.id)}" aria-pressed="${pressed}" title="${escapeHtml(hint)}">` +
        `${escapeHtml(model.label)} <small>${escapeHtml(horizonLabel(model.horizonHours))}</small>` +
        '</button>';
    })
    .join('');
}

function renderStatus(): void {
  const elements = els;
  if (!elements) return;

  if (longRangeModel.status === 'loading') {
    const label = longRangeModel.selectedModel?.label ?? 'forecast';
    elements.status.textContent = `Loading ${label}\u2026`;
    return;
  }

  if (longRangeModel.status === 'error') {
    const message = longRangeModel.error ?? 'The forecast could not be loaded.';
    const retry = longRangeModel.selectedModelId
      ? ' <button type="button" class="lr-status__retry" data-retry>Try again</button>'
      : '';
    elements.status.innerHTML = `<span>${escapeHtml(message)}</span>${retry}`;
    return;
  }

  elements.status.textContent = '';
}

function renderToggle(): void {
  if (!els) return;
  els.toggle.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset['mode'] === longRangeModel.tableMode));
  });
}

function prepareData(items: ForecastItem[]): void {
  state.days = buildDays(items);
  state.visible = buildVisibleIndexes(items);
  if (state.visible.length === 0) state.visible = items.map((_, index) => index);

  const clamped = clamp(Math.trunc(state.selectedIndex), 0, items.length - 1);
  const pending = state.pendingSelection;
  if (pending !== null) {
    state.pendingSelection = null;
    // Opening follows the frame the map shows, a model switch keeps the selected hour and falls
    // back to the nearest one the new model offers. No snapping here: the exact hour wins even
    // when the compact table does not show its column.
    const target = pending === 'keep' && state.selectedTime !== null
      ? state.selectedTime
      : mapTargetTime();
    state.selectedIndex = target === null ? clamped : nearestIndexToTime(items, target);
    syncSelectedTime(items);
    return;
  }

  state.selectedIndex = snapIndex(clamped);
  syncSelectedTime(items);
}

/** Remembers the instant behind the selected index so it can be re-found in another model. */
function syncSelectedTime(items: ForecastItem[]): void {
  const item = items[state.selectedIndex];
  state.selectedTime = item ? itemDate(item).getTime() : null;
}

function buildDays(items: ForecastItem[]): DayGroup[] {
  const days: DayGroup[] = [];

  items.forEach((item, index) => {
    const date = itemDate(item);
    const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
    const last = days[days.length - 1];
    if (last && last.key === key) {
      last.end = index;
      return;
    }
    days.push({
      key,
      // Two letters keep the axis readable when many days share a narrow pane.
      weekday: date.toLocaleDateString([], { weekday: 'short' }).slice(0, 2),
      dayOfMonth: String(date.getDate()),
      start: index,
      end: index
    });
  });

  return days;
}

function buildVisibleIndexes(items: ForecastItem[]): number[] {
  if (longRangeModel.tableMode === 'full') return items.map((_, index) => index);

  const indexes: number[] = [];
  items.forEach((item, index) => {
    if (COMPACT_HOURS.includes(itemDate(item).getHours())) indexes.push(index);
  });
  return indexes;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function snapIndex(index: number): number {
  if (longRangeModel.tableMode === 'full' || state.visible.length === 0) return index;

  let best = state.visible[0] ?? index;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const candidate of state.visible) {
    const distance = Math.abs(candidate - index);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = candidate;
    }
  }
  return best;
}

function firstVisibleOfDay(day: DayGroup): number {
  for (const index of state.visible) {
    if (index >= day.start && index <= day.end) return index;
  }
  return day.start;
}

/* ------------------------------------------------------------------ *
 * Weekday axis
 * ------------------------------------------------------------------ */

function renderDays(): void {
  const elements = els;
  if (!elements) return;

  if (state.days.length === 0) {
    elements.days.innerHTML = '';
    return;
  }

  elements.days.innerHTML = state.days
    .map((day, index) => {
      const pressed = state.selectedIndex >= day.start && state.selectedIndex <= day.end;
      return `<button type="button" class="lr-day" data-day="${index}" aria-pressed="${pressed}">` +
        `<span class="lr-day__name">${escapeHtml(day.weekday)}</span>` +
        `<span class="lr-day__num">${escapeHtml(day.dayOfMonth)}</span>` +
        '</button>';
    })
    .join('');

  // Position every label over its day band: the series starts at the current hour, so the first
  // and last day are shorter than 24 hours and a fixed grid would misalign the labels.
  const buttons = elements.days.querySelectorAll<HTMLButtonElement>('[data-day]');
  const items = longRangeModel.series;
  // Measure the rendered SVG, not its width attribute: below 320 px the old minimum made the SVG
  // scale down, and the axis has to use the same pixel scale as the chart.
  const chartRect = elements.chart.getBoundingClientRect();
  const attrWidth = Number(elements.chart.getAttribute('width')) || chartRect.width;
  const scale = attrWidth > 0 ? chartRect.width / attrWidth : 1;
  const total = Math.max(0, (attrWidth - MARGIN.left - MARGIN.right) * scale);
  if (total > 0 && items && items.length > 0) {
    const stepPx = total / items.length;
    buttons.forEach((button) => {
      const day = state.days[Number(button.dataset['day'])];
      if (!day) return;
      const width = Math.min((day.end - day.start + 1) * stepPx, total);
      // Keep the first and last (partial) day labels inside the axis instead of letting them
      // overflow the card edge.
      const left = clamp(day.start * stepPx, 0, Math.max(0, total - width));
      button.style.left = `${left}px`;
      button.style.width = `${width}px`;
    });
  }

  // Mirror the plot area of the chart (wrap padding + scaled chart margins).
  elements.days.style.marginLeft = `${CHART_WRAP_PADDING + MARGIN.left * scale}px`;
  elements.days.style.marginRight = `${CHART_WRAP_PADDING + MARGIN.right * scale}px`;
}

function updateDaySelection(): void {
  if (!els) return;
  els.days.querySelectorAll<HTMLButtonElement>('[data-day]').forEach((button) => {
    const day = state.days[Number(button.dataset['day'])];
    button.setAttribute(
      'aria-pressed',
      String(day ? state.selectedIndex >= day.start && state.selectedIndex <= day.end : false)
    );
  });
}

/* ------------------------------------------------------------------ *
 * Chart
 * ------------------------------------------------------------------ */

function svgEl(tag: string, attrs: Record<string, string | number>, parent: Element): SVGElement {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  parent.appendChild(node);
  return node;
}

function clearChildren(node: Element): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function renderChart(): void {
  const elements = els;
  const items = longRangeModel.series;
  if (!elements || !items || items.length === 0) return;

  const svg = elements.chart;
  // No fixed minimum: a minimum wider than the card would make the SVG scale down, and the
  // weekday axis would then use a different pixel scale than the chart.
  const width = Math.max(120, elements.chartWrap.clientWidth - CHART_WRAP_PADDING * 2);
  const height = width < 560 ? 140 : 200;
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  clearChildren(svg);

  const plotW = width - MARGIN.left - MARGIN.right;
  const plotH = height - MARGIN.top - MARGIN.bottom;
  const n = items.length;
  const step = plotW / n;
  const top = MARGIN.top;
  const bottom = top + plotH;

  let maxGust = 0;
  for (const item of items) maxGust = Math.max(maxGust, item.gust);
  const yMax = Math.max(30, Math.ceil(maxGust / 5) * 5);
  const y = (value: number): number => top + plotH * (1 - Math.min(value, yMax) / yMax);
  const x = (index: number): number => MARGIN.left + ((index + 0.5) / n) * plotW;

  layout = { n, step, top, bottom, x, y };

  const defs = svgEl('defs', {}, svg);
  const gradient = svgEl('linearGradient', { id: 'lr-wind-fill', x1: '0', y1: '0', x2: '0', y2: '1' }, defs);
  svgEl('stop', { offset: '0%', 'stop-color': '#0077a4', 'stop-opacity': '0.26' }, gradient);
  svgEl('stop', { offset: '100%', 'stop-color': '#0077a4', 'stop-opacity': '0.02' }, gradient);

  // Alternating day bands and the selected day.
  state.days.forEach((day, dayIndex) => {
    const left = Math.max(MARGIN.left, x(day.start) - step / 2);
    const right = Math.min(MARGIN.left + plotW, x(day.end) + step / 2);
    if (dayIndex % 2 === 1) {
      svgEl('rect', { x: left, y: top, width: right - left, height: plotH, fill: 'rgba(0, 119, 164, 0.03)' }, svg);
    }
    if (state.selectedIndex >= day.start && state.selectedIndex <= day.end) {
      svgEl('rect', { x: left, y: top, width: right - left, height: plotH, fill: 'rgba(0, 119, 164, 0.07)' }, svg);
    }
  });

  // Night shading (local hours), one column per step so uneven series stay aligned.
  items.forEach((item, index) => {
    const hour = itemDate(item).getHours();
    if (hour >= 6 && hour < 21) return;
    svgEl('rect', {
      x: x(index) - step / 2,
      y: top,
      width: step,
      height: plotH,
      fill: 'rgba(31, 41, 51, 0.055)'
    }, svg);
  });

  // Horizontal grid + labels.
  for (let value = 0; value <= yMax; value += 10) {
    svgEl('line', {
      x1: MARGIN.left,
      x2: MARGIN.left + plotW,
      y1: y(value),
      y2: y(value),
      stroke: value === 0 ? '#c3d2dc' : '#e6eef3',
      'stroke-width': 1
    }, svg);
    svgEl('text', {
      x: MARGIN.left - 6,
      y: y(value) + 3,
      'text-anchor': 'end',
      'font-size': 9,
      fill: '#8a97a3'
    }, svg).textContent = String(value);
  }
  svgEl('text', {
    x: MARGIN.left - 6,
    y: top - 6,
    'text-anchor': 'end',
    'font-size': 9,
    'font-weight': 700,
    fill: '#8a97a3'
  }, svg).textContent = 'kn';

  const pathOf = (read: (item: ForecastItem) => number): string =>
    items.map((item, index) => `${index === 0 ? 'M' : 'L'}${x(index).toFixed(1)} ${y(read(item)).toFixed(1)}`).join(' ');

  const areaOf = (path: string): string =>
    `${path} L ${x(n - 1).toFixed(1)} ${bottom} L ${x(0).toFixed(1)} ${bottom} Z`;

  const gustPath = pathOf((item) => item.gust);
  const windPath = pathOf((item) => item.wind);

  svgEl('path', { d: areaOf(gustPath), fill: 'rgba(91, 143, 168, 0.10)' }, svg);
  svgEl('path', {
    d: gustPath,
    fill: 'none',
    stroke: '#5b8fa8',
    'stroke-width': 1.4,
    'stroke-dasharray': '4 3',
    'stroke-linejoin': 'round'
  }, svg);
  svgEl('path', { d: areaOf(windPath), fill: 'url(#lr-wind-fill)' }, svg);
  svgEl('path', {
    d: windPath,
    fill: 'none',
    stroke: '#0077a4',
    'stroke-width': 1.8,
    'stroke-linejoin': 'round',
    'stroke-linecap': 'round'
  }, svg);

  // Day separators.
  state.days.forEach((day, dayIndex) => {
    if (dayIndex === 0) return;
    svgEl('line', {
      x1: x(day.start) - step / 2,
      x2: x(day.start) - step / 2,
      y1: top,
      y2: bottom,
      stroke: '#cfdbe4',
      'stroke-width': 1
    }, svg);
  });

  markerLayer = svgEl('g', {}, svg) as SVGGElement;
  drawMarkers();
}

function drawMarkers(): void {
  const items = longRangeModel.series;
  if (!markerLayer || !layout || !items) return;

  clearChildren(markerLayer);
  const { x, y, top, bottom } = layout;

  const marker = (index: number, color: string, radius: number): void => {
    const item = items[index];
    if (!item || index < 0 || index >= items.length) return;
    svgEl('line', {
      x1: x(index),
      x2: x(index),
      y1: top,
      y2: bottom,
      stroke: color,
      'stroke-width': 1.4,
      'stroke-opacity': 0.55
    }, markerLayer as SVGGElement);
    svgEl('circle', { cx: x(index), cy: y(item.gust), r: radius * 0.8, fill: '#fff', stroke: color, 'stroke-width': 1.4 }, markerLayer as SVGGElement);
    svgEl('circle', { cx: x(index), cy: y(item.wind), r: radius, fill: color, stroke: '#fff', 'stroke-width': 2 }, markerLayer as SVGGElement);
  };

  if (state.hoverIndex !== null && state.hoverIndex !== state.selectedIndex) {
    marker(state.hoverIndex, '#b6c6d2', 3);
  }
  marker(state.selectedIndex, '#0077a4', 4.2);
}

function pointerToIndex(event: MouseEvent): number {
  const elements = els;
  const currentLayout = layout;
  if (!elements || !currentLayout) return 0;

  const rect = elements.chart.getBoundingClientRect();
  const width = Number(elements.chart.getAttribute('width')) || rect.width;
  if (rect.width === 0) return 0;

  const px = (event.clientX - rect.left) * (width / rect.width);
  const plotW = width - MARGIN.left - MARGIN.right;
  const index = Math.round(((px - MARGIN.left) / plotW) * currentLayout.n - 0.5);
  return clamp(index, 0, currentLayout.n - 1);
}

function handleChartMove(event: MouseEvent): void {
  const items = longRangeModel.series;
  if (!items) return;

  const index = pointerToIndex(event);
  if (index !== state.hoverIndex) {
    state.hoverIndex = index;
    drawMarkers();
  }
  showTooltip(index, event);
}

function handleChartLeave(): void {
  state.hoverIndex = null;
  if (els) els.tooltip.classList.remove('is-visible');
  drawMarkers();
}

function handleChartClick(event: MouseEvent): void {
  selectIndex(pointerToIndex(event), true);
}

function showTooltip(index: number, event: MouseEvent): void {
  const elements = els;
  const items = longRangeModel.series;
  const item = items?.[index];
  if (!elements || !item) return;

  const icon = weatherIcon(item);
  const iconHtml = icon.className
    ? `<i class="wi ${icon.className}"></i> `
    : '';
  const direction = item.direction === null ? '\u2014' : `${compassLabel(item.direction)} ${Math.round(item.direction)}\u00B0`;

  elements.tooltip.innerHTML =
    `<b>${escapeHtml(timeLabel(item))}</b><br>` +
    `Wind <b>${formatKn(item.wind)} kn</b> \u00B7 gusts <b>${formatKn(item.gust)} kn</b><br>` +
    `${escapeHtml(direction)} \u00B7 ${iconHtml}${escapeHtml(icon.description)}`;
  elements.tooltip.classList.add('is-visible');

  const wrapRect = elements.chartWrap.getBoundingClientRect();
  const tooltipWidth = elements.tooltip.offsetWidth || 150;
  let left = event.clientX - wrapRect.left + 14;
  if (left + tooltipWidth > wrapRect.width - 6) left = event.clientX - wrapRect.left - tooltipWidth - 14;
  elements.tooltip.style.left = `${Math.max(6, left)}px`;
}

/* ------------------------------------------------------------------ *
 * Table
 * ------------------------------------------------------------------ */

function renderTable(): void {
  const elements = els;
  const items = longRangeModel.series;
  if (!elements || !items) return;

  const visible = state.visible;
  const dayStartIndexes = new Set<number>();

  const spans = state.days
    .map((day, dayIndex) => {
      let count = 0;
      let first: number | null = null;
      for (const index of visible) {
        if (index < day.start || index > day.end) continue;
        count++;
        if (first === null) first = index;
      }
      if (first !== null) dayStartIndexes.add(first);
      return { day, dayIndex, count };
    })
    .filter((span) => span.count > 0);

  const dayRow = spans
    .map((span) => `<th colspan="${span.count}" data-day="${span.dayIndex}">${escapeHtml(span.day.weekday)} ${escapeHtml(span.day.dayOfMonth)}</th>`)
    .join('');

  const hourRow = visible
    .map((index) => {
      const item = items[index];
      if (!item) return '';
      const dayStart = dayStartIndexes.has(index) ? ' class="is-day-start"' : '';
      return `<th${dayStart} data-index="${index}">${pad2(itemDate(item).getHours())}</th>`;
    })
    .join('');

  const bodyRow = (label: string, cell: (item: ForecastItem, index: number, dayStart: boolean) => string): string => {
    const cells = visible
      .map((index) => {
        const item = items[index];
        if (!item) return '';
        return cell(item, index, dayStartIndexes.has(index));
      })
      .join('');
    return `<tr><td class="lr-row-label">${label}</td>${cells}</tr>`;
  };

  const windRow = bodyRow('Wind', (item, index, dayStart) =>
    `<td class="${windBands.classFor(item.wind)}${dayStart ? ' is-day-start' : ''}" data-index="${index}">${formatKn(item.wind)}</td>`);
  const gustRow = bodyRow('Gusts', (item, index, dayStart) =>
    `<td class="${windBands.classFor(item.gust)}${dayStart ? ' is-day-start' : ''}" data-index="${index}">${formatKn(item.gust)}</td>`);
  const dirRow = bodyRow('Dir', (item, index, dayStart) => {
    const rotation = item.direction === null ? 0 : windDirection.rotationDeg(item.direction);
    const arrow = item.direction === null ? '?' : '\u27A4';
    return `<td class="lr-cell--dir${dayStart ? ' is-day-start' : ''}" data-index="${index}">` +
      `<span class="lr-dir" style="--dir-deg:${rotation}deg">${arrow}</span></td>`;
  });
  const skyRow = bodyRow('Sky', (item, index, dayStart) => {
    const icon = weatherIcon(item);
    const content = icon.className
      ? `<i class="wi ${icon.className} lr-sky" role="img" aria-label="${escapeHtml(icon.description)}" title="${escapeHtml(icon.description)}"></i>`
      : '\u2013';
    return `<td class="lr-cell--weather${dayStart ? ' is-day-start' : ''}" data-index="${index}">${content}</td>`;
  });

  elements.table.innerHTML =
    '<thead>' +
    `<tr class="lr-day-row"><th class="lr-corner"></th>${dayRow}</tr>` +
    `<tr><th class="lr-corner"></th>${hourRow}</tr>` +
    '</thead>' +
    `<tbody>${windRow}${gustRow}${dirRow}${skyRow}</tbody>`;

  paintSelection();
}

function paintSelection(): void {
  if (!els) return;
  els.table.querySelectorAll<HTMLElement>('.is-hour-active').forEach((cell) => {
    cell.classList.remove('is-hour-active');
  });
  els.table.querySelectorAll<HTMLElement>(`[data-index="${state.selectedIndex}"]`).forEach((cell) => {
    cell.classList.add('is-hour-active');
  });
}

function renderReadout(): void {
  const elements = els;
  const item = longRangeModel.series?.[state.selectedIndex];
  if (!elements || !item) return;

  const icon = weatherIcon(item);
  const iconHtml = icon.className ? `<i class="wi ${icon.className}"></i> ` : '';
  const direction = item.direction === null ? '\u2014' : `${compassLabel(item.direction)} ${Math.round(item.direction)}\u00B0`;

  elements.when.textContent = timeLabel(item);
  elements.readout.innerHTML =
    `<span>${formatKn(item.wind)} kn \u00B7 gusts ${formatKn(item.gust)} kn \u00B7 ` +
    `${escapeHtml(direction)} \u00B7 ${iconHtml}${escapeHtml(icon.description)}</span>`;
}

function scrollTableTo(index: number, center: boolean): void {
  if (!els) return;

  const cell = els.table.querySelector<HTMLElement>(`th[data-index="${index}"]`);
  if (!cell) return;

  const target = center
    ? cell.offsetLeft - els.tableScroll.clientWidth / 2 + cell.offsetWidth / 2
    : cell.offsetLeft - 48;
  els.tableScroll.scrollTo({ left: Math.max(0, target), behavior: 'smooth' });
}

/** Scrolls to the closest visible column; the selected hour itself may be filtered out. */
function scrollTableToNearest(index: number, center: boolean): void {
  if (state.visible.includes(index)) {
    scrollTableTo(index, center);
    return;
  }

  let best: number | null = state.visible[0] ?? null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const candidate of state.visible) {
    const distance = Math.abs(candidate - index);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = candidate;
    }
  }
  if (best !== null) scrollTableTo(best, center);
}

/** Instant of the frame the map currently shows; null before the index is loaded. */
function mapTargetTime(): number | null {
  const timestamp = weatherProviderModel.activeTimestamp;
  if (!timestamp) return null;
  try {
    return timeUtils.parseModelTimestamp(timestamp).getTime();
  } catch {
    return null;
  }
}

/** Item whose time is closest to an instant. */
function nearestIndexToTime(items: ForecastItem[], target: number): number {
  let best = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  items.forEach((item, index) => {
    const distance = Math.abs(itemDate(item).getTime() - target);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = index;
    }
  });
  return best;
}

/* ------------------------------------------------------------------ *
 * Selection
 * ------------------------------------------------------------------ */

function selectIndex(rawIndex: number, scroll: boolean): void {
  const items = longRangeModel.series;
  if (!items || items.length === 0 || !Number.isFinite(rawIndex)) return;

  state.selectedIndex = snapIndex(clamp(Math.trunc(rawIndex), 0, items.length - 1));
  syncSelectedTime(items);
  renderChart();
  paintSelection();
  renderReadout();
  updateDaySelection();

  if (scroll) scrollTableTo(state.selectedIndex, true);
}

/** Selects 13:00 of a day; the partial first/last day falls back to the nearest hour. */
function selectDay(day: DayGroup): void {
  const index = snapIndex(indexAtHour(day, 13));
  selectIndex(index, false);
  scrollTableToNearest(index, false);
}

/** Index of the item closest to a local hour inside a day. */
function indexAtHour(day: DayGroup, hour: number): number {
  const items = longRangeModel.series ?? [];
  let best = firstVisibleOfDay(day);
  let bestDistance = Number.POSITIVE_INFINITY;

  for (let index = day.start; index <= day.end; index++) {
    const item = items[index];
    if (!item) continue;
    const distance = Math.abs(itemDate(item).getHours() - hour);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = index;
    }
  }

  return best;
}

/* ------------------------------------------------------------------ *
 * Resize
 * ------------------------------------------------------------------ */

function handleResize(): void {
  if (resizeTimer !== null) window.clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(() => {
    resizeTimer = null;
    if (!els?.dialog.open || longRangeModel.status !== 'ready') return;
    try {
      renderChart();
      renderDays();
    } catch (error: unknown) {
      logger.warn('Long-range chart resize failed:', error);
    }
  }, 120);
}
