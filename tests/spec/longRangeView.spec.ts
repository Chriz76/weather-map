/**
 * TODO: minimal smoke test for src/views/longRangeView.ts. It covers mounting and the ready
 * render (chips, weekday axis, table). Extend with interaction coverage (day click, mode toggle,
 * chart hover) once the chart seams are worth pinning.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { longRangeModels } from '../../src/config/longRangeModels';
import { longRangeModel } from '../../src/models/longRangeModel';
import type { ForecastItem } from '../../src/types';

const START = Date.UTC(2026, 11, 13, 18, 0, 0);

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

function modelKey(seconds: number): string {
  const date = new Date(seconds);
  return (
    `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}` +
    `_${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}`
  );
}

function series(hours: number, startOffsetHours = 0, stepHours = 1): ForecastItem[] {
  const items: ForecastItem[] = [];
  for (let index = 0; index < hours; index++) {
    const time = START + (startOffsetHours + index * stepHours) * 3600 * 1000;
    const date = new Date(time);
    items.push({
      hour: `${pad2(date.getUTCHours())}:00`,
      wind: 8 + (index % 12),
      gust: 14 + (index % 16),
      direction: (180 + index * 5) % 360,
      weatherCode: index % 3 === 0 ? 3 : 1,
      isDay: index % 24 > 6 && index % 24 < 20,
      fullKey: modelKey(time)
    });
  }
  return items;
}

describe('long-range view', () => {
  beforeAll(() => {
    // jsdom does not implement the top-layer API of <dialog>.
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement): void {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement): void {
      this.removeAttribute('open');
    };
  });

  it('mounts the dialog once and renders the ready screen', async () => {
    const { initLongRangeView } = await import('../../src/views/longRangeView');

    initLongRangeView();
    initLongRangeView();

    expect(document.querySelectorAll('dialog.long-range-view')).toHaveLength(1);

    longRangeModel.open({ lat: 46.5, lng: 9.5 }, [...longRangeModels], 'icon');
    longRangeModel.setSeries('icon', series(30));

    const dialog = document.querySelector('dialog.long-range-view');
    expect(dialog?.getAttribute('data-status')).toBe('ready');
    expect(dialog?.querySelectorAll('.lr-chip')).toHaveLength(longRangeModels.length);
    expect((dialog?.querySelectorAll('.lr-day').length ?? 0)).toBeGreaterThan(0);
    expect((dialog?.querySelectorAll('.lr-table tbody td[data-index]').length ?? 0)).toBeGreaterThan(0);
    expect(dialog?.querySelector('.lr-table')?.textContent).toContain('Wind');
  });

  it('keeps the selected hour across a model switch and falls back to the nearest one', async () => {
    const { initLongRangeView } = await import('../../src/views/longRangeView');
    initLongRangeView();

    longRangeModel.setTableMode('full');
    longRangeModel.open({ lat: 46.5, lng: 9.5 }, [...longRangeModels], 'icon');
    longRangeModel.setSeries('icon', series(30));

    const dialog = document.querySelector<HTMLElement>('dialog.long-range-view') as HTMLElement;
    const cell = dialog.querySelector<HTMLElement>('.lr-table tbody td[data-index="5"]');
    expect(cell).not.toBeNull();
    cell?.click();
    expect(dialog.querySelector<HTMLElement>('.is-hour-active')?.dataset['index']).toBe('5');

    longRangeModel.selectModel('ecmwf');
    // Three-hour steps, one hour offset: the hour at index 5 is gone, its neighbour at index 1 wins.
    longRangeModel.setSeries('ecmwf', series(10, 1, 3));

    expect(dialog.querySelector<HTMLElement>('.lr-table tbody .is-hour-active')?.dataset['index']).toBe('1');

    // Switching back keeps the hour that is now selected (index 1 = START + 4 h).
    longRangeModel.selectModel('icon');
    longRangeModel.setSeries('icon', series(30));

    expect(dialog.querySelector<HTMLElement>('.lr-table tbody .is-hour-active')?.dataset['index']).toBe('4');
  });
});
