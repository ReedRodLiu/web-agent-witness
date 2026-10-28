import { describe, expect, it } from 'vitest';
import { weatherAdapter } from '../src/adapter';
import { buildDemoAdvice, buildDemoForecast, DEMO_RUN_TIMES, getDemoMapValueForGarden, sampleDemoField } from '../src/demo-model';
import { buildFiveDayRows, buildHourlyRows } from '../src/forecast-view-model';
import { buildAdviceText, buildForecastCsv, safeGardenFilename } from '../src/workbench-export';

describe('workbench model consistency and exports', () => {
  it('uses the selected garden, batch, and hour in each map value and advice score', () => {
    const registry = weatherAdapter.listGardens();
    expect(registry.status).toBe('ready');
    if (registry.status !== 'ready') throw new Error('Approved garden registry was unavailable.');
    const garden = registry.value.find((item) => item.id === 75);
    expect(garden).toBeDefined();
    if (!garden) throw new Error('Garden 75 is missing.');

    for (const product of ['rain', 'tmax24', 'tmin24', '10uv24', 'rh2ma24', 'picking', 'making'] as const) {
      const marker = getDemoMapValueForGarden(garden, product, DEMO_RUN_TIMES[1], 11);
      const field = sampleDemoField(product, DEMO_RUN_TIMES[1], 11, garden.longitude, garden.latitude, registry.value);
      expect(field).toEqual(marker);
      if (product === 'picking' || product === 'making') expect(marker.value).toBeGreaterThanOrEqual(0);
      if (product === 'picking' || product === 'making') expect(marker.value).toBeLessThanOrEqual(100);
    }

    const advice = buildDemoAdvice(garden, DEMO_RUN_TIMES[1], 11);
    expect(advice.pickingScore).toBeGreaterThanOrEqual(0);
    expect(advice.pickingScore).toBeLessThanOrEqual(100);
    expect(advice.makingScore).toBeGreaterThanOrEqual(0);
    expect(advice.makingScore).toBeLessThanOrEqual(100);
    expect(advice.pickingText).not.toBe('');
    expect(advice.makingText).not.toBe('');
  });

  it('exports the selected garden forecast with fixed-demo provenance and actual hourly and daily values', () => {
    const registry = weatherAdapter.listGardens();
    expect(registry.status).toBe('ready');
    if (registry.status !== 'ready') throw new Error('Approved garden registry was unavailable.');
    const garden = registry.value.find((item) => item.id === 62);
    expect(garden).toBeDefined();
    if (!garden) throw new Error('Garden 62 is missing.');

    const hourlyResult = buildHourlyRows(buildDemoForecast(garden, 'hourly', DEMO_RUN_TIMES[1]));
    const dailyResult = buildFiveDayRows(buildDemoForecast(garden, 'daily', DEMO_RUN_TIMES[1]));
    expect(hourlyResult.status).toBe('ready');
    expect(dailyResult.status).toBe('ready');
    if (hourlyResult.status !== 'ready' || dailyResult.status !== 'ready') throw new Error('Demo forecast rows did not build.');
    const csv = buildForecastCsv(garden, DEMO_RUN_TIMES[1], 7, hourlyResult.value, dailyResult.value);

    expect(csv.startsWith('\uFEFF记录类型,数据来源,茶园编号')).toBe(true);
    expect(csv).toContain('离线演示 · 固定数据 · 非实时预报');
    const dataRows = csv.split('\r\n').slice(1, -1);
    expect(dataRows.length).toBe(29);
    expect(dataRows.every((row) => row.split(',')[2] === '62')).toBe(true);
    expect(csv).toContain('F9271');
    expect(csv).toContain('2026-10-28 20:00:00');
    expect(csv).toContain('逐小时');
    expect(csv).toContain('逐日');
    expect(csv.split('\r\n')).toHaveLength(31);
    expect(csv).not.toContain('茶园 75');
  });

  it('quotes exported names and keeps filenames free of paths', () => {
    const garden = { id: 79, name: '样例,茶园/北园', stationCode: 'S-1', longitude: 118, latitude: 27 } as const;
    const hourly = buildHourlyRows(buildDemoForecast(garden, 'hourly', DEMO_RUN_TIMES[0]));
    const daily = buildFiveDayRows(buildDemoForecast(garden, 'daily', DEMO_RUN_TIMES[0]));
    expect(hourly.status).toBe('ready');
    expect(daily.status).toBe('ready');
    if (hourly.status !== 'ready' || daily.status !== 'ready') throw new Error('Demo forecast rows did not build.');
    const csv = buildForecastCsv(garden, DEMO_RUN_TIMES[0], 0, hourly.value, daily.value);
    expect(csv).toContain('"样例,茶园/北园"');
    const filename = safeGardenFilename(garden, '作业建议', 'txt');
    expect(filename).toBe('茶园-79-样例,茶园-北园-作业建议-20261028.txt');
    expect(filename).not.toMatch(/[\\/]/);

    const advice = buildDemoAdvice(garden, DEMO_RUN_TIMES[0], 0);
    const text = buildAdviceText(garden, DEMO_RUN_TIMES[0], 0, advice, hourly.value[0]!);
    expect(text).toContain('2026-10-28 08:00:00');
    expect(text).toContain('采摘适宜度');
    expect(text).toContain('制茶适宜度');
    expect(text).toContain('固定离线演示');
  });
});
