import { describe, expect, it } from 'vitest';
import { weatherAdapter } from '../src/adapter';
import {
  buildDemoForecast,
  buildDemoObservation,
  createDemoFieldSampler,
  getDemoMapValueForGarden,
  DEMO_RUN_TIMES,
  demoRunTimeSource,
  normalizeDemoRunTime,
} from '../src/demo-model';
import { buildFiveDayRows, buildHourlyRows, buildTwelveHourWeatherSlots } from '../src/forecast-view-model';

describe('fixed offline demo model', () => {
  it('normalizes each fixed batch and produces valid source-shaped timestamps', () => {
    for (const run of DEMO_RUN_TIMES) {
      const sourceTime = demoRunTimeSource(run);
      expect(normalizeDemoRunTime(run)).toBe(run);
      expect(normalizeDemoRunTime(sourceTime)).toBe(run);
      expect(sourceTime).toMatch(/^2026-10-28 (08|20):00:00$/);
      expect(Date.parse(sourceTime.replace(' ', 'T') + 'Z')).not.toBeNaN();
    }
    expect(demoRunTimeSource(DEMO_RUN_TIMES[1])).toBe('2026-10-28 20:00:00');
  });

  it('builds 24 hourly, five daily, and ten 12-hour slots for both batches and all eight gardens', () => {
    const registry = weatherAdapter.listGardens();
    expect(registry.status).toBe('ready');
    if (registry.status !== 'ready') throw new Error('Approved garden registry was unavailable.');
    for (const run of DEMO_RUN_TIMES) {
      for (const garden of registry.value) {
        const hourly = buildDemoForecast(garden, 'hourly', run);
        const daily = buildDemoForecast(garden, 'daily', run);
        const twelve = buildDemoForecast(garden, 'twelve-hour', run);
        expect(hourly.attributes.predictionTime).toBe(demoRunTimeSource(run));
        expect(hourly.attributes.beginTime).toBe(demoRunTimeSource(run));
        expect(hourly.attributes.endTime).toBe(run === DEMO_RUN_TIMES[0] ? '2026-10-29 08:00:00' : '2026-10-29 20:00:00');
        expect(hourly.points[0]?.lon).toBe(garden.longitude);
        expect(hourly.points[0]?.lat).toBe(garden.latitude);
        expect(buildHourlyRows(hourly).status).toBe('ready');
        expect(buildFiveDayRows(daily).status).toBe('ready');
        const rowCount = buildHourlyRows(hourly);
        expect(rowCount.status === 'ready' ? rowCount.value : []).toHaveLength(24);
        const slots = buildTwelveHourWeatherSlots(daily, twelve);
        expect(slots.status === 'ready' ? slots.value : []).toHaveLength(10);
      }
    }
  });

  it('keeps shared F9271 observations identical while forecasts remain tied to each garden coordinate', () => {
    const registry = weatherAdapter.listGardens();
    expect(registry.status).toBe('ready');
    if (registry.status !== 'ready') throw new Error('Approved garden registry was unavailable.');
    const garden75 = registry.value.find((garden) => garden.id === 75);
    const garden62 = registry.value.find((garden) => garden.id === 62);
    expect(garden75).toBeDefined();
    expect(garden62).toBeDefined();
    if (!garden75 || !garden62) throw new Error('Shared station gardens are missing.');
    expect(buildDemoObservation(garden75)).toEqual(buildDemoObservation(garden62));
    const forecast75 = buildDemoForecast(garden75, 'hourly', DEMO_RUN_TIMES[0]).points[0];
    const forecast62 = buildDemoForecast(garden62, 'hourly', DEMO_RUN_TIMES[0]).points[0];
    expect(forecast75?.dataCode).not.toBe(forecast62?.dataCode);
    expect(forecast75?.lon).not.toBe(forecast62?.lon);
    expect(forecast75?.lat).not.toBe(forecast62?.lat);
  });

  it('keeps rain echoes localized and exact at each registered garden point', () => {
    const registry = weatherAdapter.listGardens();
    expect(registry.status).toBe('ready');
    if (registry.status !== 'ready') throw new Error('Approved garden registry was unavailable.');
    const garden = registry.value.find((item) => item.id === 79);
    expect(garden).toBeDefined();
    if (!garden) throw new Error('Garden 79 is missing.');
    const field = createDemoFieldSampler('rain', DEMO_RUN_TIMES[0], 3, registry.value);
    const markerValue = getDemoMapValueForGarden(garden, 'rain', DEMO_RUN_TIMES[0], 3);
    const atGarden = field(garden.longitude, garden.latitude);
    const nearby = field(garden.longitude + 0.004, garden.latitude + 0.004);
    const distant = field(garden.longitude + 0.3, garden.latitude + 0.3);
    expect(atGarden.value).toBe(markerValue.value);
    expect(nearby.value).toBeGreaterThan(distant.value);
    expect(distant.value).toBe(0);
    expect(field(garden.longitude + 0.004, garden.latitude + 0.004)).toEqual(nearby);
  });

  it('is deterministic across repeated calls and constrains daily risk values to the documented scale', () => {
    const registry = weatherAdapter.listGardens();
    expect(registry.status).toBe('ready');
    if (registry.status !== 'ready') throw new Error('Approved garden registry was unavailable.');
    const garden = registry.value.find((item) => item.id === 74);
    expect(garden).toBeDefined();
    if (!garden) throw new Error('Garden 74 is missing.');
    const first = buildDemoForecast(garden, 'daily', DEMO_RUN_TIMES[1]);
    const second = buildDemoForecast(garden, 'daily', DEMO_RUN_TIMES[1]);
    expect(first).toEqual(second);
    for (const field of ['tea_freeze24_value', 'tea_drought24_value', 'tea_hightemp24_value', 'tea_rainy24_value']) {
      const values = first.points[0]?.[field];
      expect(Array.isArray(values) ? values.every((value) => typeof value === 'number' && value >= 0 && value <= 4) : false).toBe(true);
    }
  });
});
