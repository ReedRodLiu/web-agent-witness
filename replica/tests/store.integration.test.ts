import { readFileSync } from 'node:fs';
import { createPinia } from 'pinia';
import { describe, expect, it } from 'vitest';
import { approvedFixtures } from '../src/fixture-index';
import { createWeatherStore } from '../src/store';

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('Fixture shape is invalid.');
  return value as Record<string, unknown>;
}

function sourcePredictionTime(gardenId: '75' | '62'): string {
  const fixture = record(approvedFixtures.forecasts[gardenId]?.daily);
  const attrs = record(record(record(fixture.body).data).attrs);
  if (typeof attrs.predictionTime !== 'string') throw new Error('Fixture prediction time is invalid.');
  return attrs.predictionTime;
}

describe('weather foundation integration', () => {
  it('loads approved fixtures through the real adapter and Pinia store across shared-station gardens', async () => {
    const useStore = createWeatherStore({ requestDeadlineMs: 1_000 });
    const store = useStore(createPinia());

    await store.initialize();
    expect(store.selectedGardenId).toBe(79);
    expect(store.observation.status).toBe('ready');
    if (store.observation.status !== 'ready') throw new Error('Garden 79 observation did not load.');
    expect(store.observation.value.stationCode).toBe('58722');

    await store.selectGarden(75);
    expect(store.observation.status).toBe('ready');
    if (store.observation.status !== 'ready') throw new Error('Garden 75 observation did not load.');
    expect(store.observation.value.stationCode).toBe('F9271');
    expect(store.hourly.status).toBe('ready');
    if (store.hourly.status !== 'ready') throw new Error('Garden 75 hourly forecast did not load.');
    const garden75 = store.gardens.find((garden) => garden.id === 75);
    const point75 = store.hourly.value.points[0];
    expect(garden75).toBeDefined();
    expect(point75).toBeDefined();
    expect(point75?.lon).toBe(garden75?.longitude);
    expect(point75?.lat).toBe(garden75?.latitude);
    expect(store.daily.status).toBe('ready');
    if (store.daily.status !== 'ready') throw new Error('Garden 75 daily forecast did not load.');
    const predictionTime75 = store.daily.value.attributes.predictionTime;
    expect(predictionTime75).toBe(sourcePredictionTime('75'));

    await store.selectGarden(62);
    expect(store.observation.status).toBe('ready');
    if (store.observation.status !== 'ready') throw new Error('Garden 62 observation did not load.');
    expect(store.observation.value.stationCode).toBe('F9271');
    expect(store.hourly.status).toBe('ready');
    if (store.hourly.status !== 'ready') throw new Error('Garden 62 hourly forecast did not load.');
    const garden62 = store.gardens.find((garden) => garden.id === 62);
    const point62 = store.hourly.value.points[0];
    expect(garden62).toBeDefined();
    expect(point62).toBeDefined();
    expect(point62?.lon).toBe(garden62?.longitude);
    expect(point62?.lat).toBe(garden62?.latitude);
    expect(point62?.lon).not.toBe(point75?.lon);
    expect(point62?.lat).not.toBe(point75?.lat);
    expect(store.daily.status).toBe('ready');
    if (store.daily.status !== 'ready') throw new Error('Garden 62 daily forecast did not load.');
    const predictionTime62 = store.daily.value.attributes.predictionTime;
    expect(predictionTime62).toBe(sourcePredictionTime('62'));
    expect(predictionTime62).not.toBe(predictionTime75);

    expect(store.hourly.status).toBe('ready');
    if (store.hourly.status !== 'ready') throw new Error('Garden 62 hourly forecast did not load.');
    expect(store.hourly.value.attributes.predictionTime).toBe('2026-10-22 20:00:00');
    expect(store.hourly.value.attributes.beginTime).toBe('2026-10-23 00:00:00');
    await store.requestHourlyPredictionTime(store.hourly.value.attributes.beginTime);
    expect(store.hourly).toEqual({ status: 'notcaptured' });
    expect(store.daily.status).toBe('ready');
    await store.requestHourlyPredictionTime('2026-10-22 20:00:00');
    expect(store.hourly.status).toBe('ready');
    if (store.hourly.status === 'ready') expect(store.hourly.value.attributes.predictionTime).toBe('2026-10-22 20:00:00');
  });

  it('keeps persistence, network, polling, and focus refresh APIs out of the adapter/store foundation', () => {
    const source = [
      readFileSync(new URL('../src/store.ts', import.meta.url), 'utf8'),
      readFileSync(new URL('../src/adapter.ts', import.meta.url), 'utf8'),
    ].join('\n');
    expect(source).not.toMatch(/\b(localStorage|sessionStorage|indexedDB|fetch|XMLHttpRequest|setInterval|visibilitychange|visibilityState|document|window)\b/);
    expect(source).toMatch(/\bsetTimeout\b/);
  });
});
