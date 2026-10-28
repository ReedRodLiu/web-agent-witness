import { createPinia } from 'pinia';
import { describe, expect, it, vi } from 'vitest';
import { weatherAdapter, type WeatherAdapter } from '../src/adapter';
import { createWeatherStore } from '../src/store';
import type { DataResult, Forecast, GardenId, Observation } from '../src/types';

const observation: Observation = {
  stationCode: 'test-station',
  measurements: {
    stationCode: 'test-station',
    airtemp_current_happenTime: null,
    airtemp_current_value: 0,
    rh_current_happenTime: null,
    rh_current_value: null,
    vis_min_1h_beginTime: null,
    vis_min_1h_endTime: null,
    vis_min_1h_happenTime: null,
    vis_min_1h_value: null,
    wind_current_happenTime: null,
    wind_current_dir_value: null,
    wind_current_speed_value: null,
    wind_current_power_value: null,
    rain_sum_1h_beginTime: null,
    rain_sum_1h_endTime: null,
    rain_sum_1h_value: 0,
  },
};
const forecast: Forecast = {
  attributes: { predictionTime: 'source-time', timeInterval: '1h', beginTime: 'source-begin', endTime: 'source-end' },
  points: [],
};
const readyObservation = (stationCode: string): DataResult<Observation> => ({
  status: 'ready', value: { ...observation, stationCode, measurements: { ...observation.measurements, stationCode } },
});
const readyForecast: DataResult<Forecast> = { status: 'ready', value: forecast };

function baseAdapter(overrides: Partial<WeatherAdapter> = {}): WeatherAdapter {
  return {
    listGardens: () => weatherAdapter.listGardens(),
    loadFixedContent: () => weatherAdapter.loadFixedContent(),
    loadIndexProducts: () => weatherAdapter.loadIndexProducts(),
    loadObservation: async () => readyObservation('loaded'),
    loadForecast: async () => readyForecast,
    ...overrides,
  };
}

function storeFor(adapter: WeatherAdapter = baseAdapter(), deadlineMs = 100) {
  const useStore = createWeatherStore({ adapter, requestDeadlineMs: deadlineMs });
  return useStore(createPinia());
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}


describe('weather Pinia store', () => {
  it('keeps map controls and per-product time selections independent from garden switching', async () => {
    const store = storeFor(baseAdapter());
    expect(store.mapRegion).toBe('nanping');
    expect(store.weatherGridProduct).toBe('rain');
    expect(store.teaIndexProduct).toBe('making');
    expect(store.smartGardenVisible).toBe(true);
    expect(store.mapBoundariesVisible).toBe(true);

    await store.initialize();
    store.setMapRegion('wuyishan');
    store.setWeatherGridProduct('tmax24');
    store.setWeatherGridTime('tmax24', { originTime: '2026-10-20T08:00', validTime: '2026-10-20T08:00' });
    store.setWeatherGridProduct('rh2ma24');
    store.setWeatherGridTime('rh2ma24', { originTime: '2026-10-21T08:00', validTime: '2026-10-21T14:00' });
    store.setTeaIndexProduct('picking');
    store.setTeaIndexTime('picking', { originTime: '2026-10-22T20:00', validTime: '2026-10-22T21:00' });
    store.setSmartGardenVisible(false);
    store.setMapBoundariesVisible(false);

    await store.selectGarden(62);
    expect(store.mapRegion).toBe('wuyishan');
    expect(store.weatherGridProduct).toBe('rh2ma24');
    expect(store.weatherGridTimes.rh2ma24.validTime).toBe('2026-10-21T14:00');
    expect(store.weatherGridTimes.tmax24.originTime).toBe('2026-10-20T08:00');
    expect(store.teaIndexProduct).toBe('picking');
    expect(store.teaIndexTimes.picking.validTime).toBe('2026-10-22T21:00');
    expect(store.smartGardenVisible).toBe(false);
    expect(store.mapBoundariesVisible).toBe(false);
  });
  it('defaults to garden 79 and same-id selection does not issue another panel request', async () => {
    const loadObservation = vi.fn(async () => readyObservation('loaded'));
    const loadFixedContent = vi.fn(() => weatherAdapter.loadFixedContent());
    const loadIndexProducts = vi.fn(() => weatherAdapter.loadIndexProducts());
    const store = storeFor(baseAdapter({ loadObservation, loadFixedContent, loadIndexProducts }));
    expect(store.selectedGardenId).toBe(79);
    await store.initialize();
    expect(store.observation.status).toBe('ready');
    expect(store.fixedContent.status).toBe('ready');
    expect(store.indexProducts.status).toBe('ready');
    expect(loadObservation).toHaveBeenCalledTimes(1);
    await store.selectGarden(79);
    expect(loadObservation).toHaveBeenCalledTimes(1);
    await store.selectGarden(75);
    expect(loadObservation).toHaveBeenCalledTimes(2);
    expect(loadFixedContent).toHaveBeenCalledTimes(1);
    expect(loadIndexProducts).toHaveBeenCalledTimes(1);
  });

  it('requests hourly times for the current garden only and keeps same-time selection idempotent', async () => {
    const loadForecast = vi.fn(async (_id: GardenId, product: string, predictionTime?: string) =>
      product === 'hourly' && predictionTime === 'not-in-source' ? { status: 'notcaptured' as const } : readyForecast);
    const store = storeFor(baseAdapter({ loadForecast }));
    await store.initialize();
    const dailyBefore = store.daily;
    const twelveHourBefore = store.twelveHour;
    const initialHourlyCallCount = loadForecast.mock.calls.filter(([, product]) => product === 'hourly').length;

    await store.requestHourlyPredictionTime('source-time');
    expect(loadForecast.mock.calls.filter(([, product]) => product === 'hourly')).toHaveLength(initialHourlyCallCount);
    expect(store.hourlyRequestedPredictionTime).toBeNull();

    await store.requestHourlyPredictionTime('not-in-source');
    expect(store.hourly).toEqual({ status: 'notcaptured' });
    expect(store.hourlyRequestedPredictionTime).toBe('not-in-source');
    expect(store.daily).toBe(dailyBefore);
    expect(store.twelveHour).toBe(twelveHourBefore);
    const requestedCalls = loadForecast.mock.calls.filter(([, product]) => product === 'hourly');
    expect(requestedCalls.at(-1)).toEqual([79, 'hourly', 'not-in-source']);

    await store.requestHourlyPredictionTime('not-in-source');
    expect(loadForecast.mock.calls.filter(([, product]) => product === 'hourly')).toHaveLength(initialHourlyCallCount + 1);
    await store.selectGarden(62);
    expect(store.hourlyRequestedPredictionTime).toBeNull();
    expect(store.hourly.status).toBe('ready');
    expect(loadForecast.mock.calls.filter(([, product]) => product === 'hourly').at(-1)).toEqual([62, 'hourly']);
  });

  it('ignores late hourly time success and failure after a newer same-garden request', async () => {
    const oldSuccess = deferred<DataResult<Forecast>>();
    const oldFailure = deferred<DataResult<Forecast>>();
    const current = deferred<DataResult<Forecast>>();
    const adapter = baseAdapter({
      loadForecast: async (_id, product, predictionTime) => {
        if (product !== 'hourly' || predictionTime === undefined) return readyForecast;
        if (predictionTime === 'old-success') return oldSuccess.promise;
        if (predictionTime === 'old-failure') return oldFailure.promise;
        return current.promise;
      },
    });
    const store = storeFor(adapter, 10_000);
    await store.initialize();

    const oldSuccessRequest = store.requestHourlyPredictionTime('old-success');
    const oldFailureRequest = store.requestHourlyPredictionTime('old-failure');
    const currentRequest = store.requestHourlyPredictionTime('current-time');
    current.resolve({ status: 'ready', value: { ...forecast, attributes: { ...forecast.attributes, predictionTime: 'current-time' } } });
    await currentRequest;
    oldSuccess.resolve({ status: 'ready', value: { ...forecast, attributes: { ...forecast.attributes, predictionTime: 'old-success' } } });
    oldFailure.reject(new Error('late old-time failure'));
    await Promise.all([oldSuccessRequest, oldFailureRequest]);

    expect(store.hourly.status).toBe('ready');
    if (store.hourly.status === 'ready') expect(store.hourly.value.attributes.predictionTime).toBe('current-time');
  });

  it('clears every old panel immediately when changing gardens and updates panels independently', async () => {
    const delayedObservation = deferred<DataResult<Observation>>();
    const adapter = baseAdapter({
      loadObservation: async (id) => id === 77 ? delayedObservation.promise : readyObservation(`garden-${id}`),
      loadForecast: async (_id, product) => product === 'hourly' ? { status: 'empty' } : readyForecast,
    });
    const store = storeFor(adapter);
    await store.initialize();
    expect(store.observation.status).toBe('ready');
    const switchPromise = store.selectGarden(77);
    expect(store.selectedGardenId).toBe(77);
    expect(store.observation.status).toBe('loading');
    expect(store.hourly.status).toBe('loading');
    expect(store.daily.status).toBe('loading');
    expect(store.twelveHour.status).toBe('loading');
    delayedObservation.resolve({ status: 'empty' });
    await switchPromise;
    expect(store.observation.status).toBe('empty');
    expect(store.hourly.status).toBe('empty');
    expect(store.daily.status).toBe('ready');
    expect(store.twelveHour.status).toBe('ready');
  });

  it('times out an actually hanging request after the local request deadline without wall-clock waiting', async () => {
    vi.useFakeTimers();
    try {
      const never = new Promise<DataResult<Observation>>(() => undefined);
      const store = storeFor(baseAdapter({ loadObservation: async () => never }), 20);
      const initializing = store.initialize();
      await vi.advanceTimersByTimeAsync(20);
      await initializing;
      expect(store.observation.status).toBe('timeout');
      expect(store.hourly.status).toBe('ready');
    } finally {
      vi.useRealTimers();
    }
  });

  it('ignores stale success and failure across A to B to A using per-panel generations', async () => {
    const firstA = deferred<DataResult<Observation>>();
    const bFailure = deferred<DataResult<Observation>>();
    const currentA = deferred<DataResult<Observation>>();
    const firstHourlyA = deferred<DataResult<Forecast>>();
    const bHourlyFailure = deferred<DataResult<Forecast>>();
    const currentHourlyA = deferred<DataResult<Forecast>>();
    let garden79Calls = 0;
    let hourly79Calls = 0;
    const adapter = baseAdapter({
      loadObservation: async (id) => {
        if (id === 79) {
          garden79Calls += 1;
          return garden79Calls === 1 ? firstA.promise : currentA.promise;
        }
        if (id === 77) return bFailure.promise;
        return readyObservation(`garden-${id}`);
      },
      loadForecast: async (id, product) => {
        if (product === 'hourly') {
          if (id === 79) {
            hourly79Calls += 1;
            return hourly79Calls === 1 ? firstHourlyA.promise : currentHourlyA.promise;
          }
          if (id === 77) return bHourlyFailure.promise;
        }
        return readyForecast;
      },
    });
    const store = storeFor(adapter, 1_000);
    const firstLoad = store.initialize();
    await Promise.resolve();
    const switchToB = store.selectGarden(77);
    await Promise.resolve();
    const switchBackToA = store.selectGarden(79);
    await Promise.resolve();

    currentA.resolve(readyObservation('current-a'));
    currentHourlyA.resolve({ status: 'ready', value: { ...forecast, attributes: { ...forecast.attributes, predictionTime: 'current-a' } } });
    await switchBackToA;
    firstA.resolve(readyObservation('stale-first-a'));
    firstHourlyA.reject(new Error('stale first-A failure'));
    bFailure.reject(new Error('stale failure'));
    bHourlyFailure.reject(new Error('stale forecast failure'));
    await Promise.all([firstLoad, switchToB]);

    expect(store.selectedGardenId).toBe(79);
    expect(store.observation.status).toBe('ready');
    if (store.observation.status === 'ready') expect(store.observation.value.stationCode).toBe('current-a');
    expect(store.hourly.status).toBe('ready');
    if (store.hourly.status === 'ready') expect(store.hourly.value.attributes.predictionTime).toBe('current-a');
  });

  it('keeps timeout, error, empty and ready states isolated to their own panels', async () => {
    const never = new Promise<DataResult<Forecast>>(() => undefined);
    const adapter = baseAdapter({
      loadObservation: async () => ({ status: 'empty' }),
      loadForecast: async (_id, product) => {
        if (product === 'hourly') throw new Error('offline');
        if (product === 'daily') return { status: 'ready', value: forecast };
        return never;
      },
    });
    const store = storeFor(adapter, 20);
    await store.initialize();
    expect(store.observation.status).toBe('empty');
    expect(store.hourly.status).toBe('error');
    expect(store.daily.status).toBe('ready');
    expect(store.twelveHour.status).toBe('timeout');
  });

  it('drops a late source response after switching to demo, then restores source mode cleanly', async () => {
    const delayedSourceHourly = deferred<DataResult<Forecast>>();
    let sourceHourlyCalls = 0;
    const adapter = baseAdapter({
      loadForecast: async (id, product) => {
        if (id === 79 && product === 'hourly' && sourceHourlyCalls++ === 0) return delayedSourceHourly.promise;
        return readyForecast;
      },
    });
    const store = storeFor(adapter, 10_000);
    const sourceLoad = store.initialize();
    await Promise.resolve();

    await store.switchDataMode('demo');
    expect(store.dataMode).toBe('demo');
    expect(store.hourly.status).toBe('ready');
    if (store.hourly.status === 'ready') expect(store.hourly.value.attributes.predictionTime).toBe('2026-10-28 08:00:00');

    delayedSourceHourly.resolve({
      status: 'ready',
      value: { ...forecast, attributes: { ...forecast.attributes, predictionTime: 'late-source-response' } },
    });
    await sourceLoad;
    expect(store.hourly.status).toBe('ready');
    if (store.hourly.status === 'ready') expect(store.hourly.value.attributes.predictionTime).toBe('2026-10-28 08:00:00');

    await store.switchDataMode('source');
    expect(store.dataMode).toBe('source');
    expect(store.hourly).toEqual(readyForecast);
  });

  it('remembers each demo product time and keeps forecasts aligned with the active product batch', async () => {
    const store = storeFor(baseAdapter());
    await store.switchDataMode('demo');
    await store.setDemoMapTime('rain', { originTime: '2026-10-28T08:00', validHour: 9 });
    await store.setDemoMapProduct('picking');
    await store.setDemoMapTime('picking', { originTime: '2026-10-28T20:00', validHour: 5 });
    expect(store.demoRunTime).toBe('2026-10-28T20:00');
    expect(store.hourly.status).toBe('ready');
    if (store.hourly.status === 'ready') expect(store.hourly.value.attributes.predictionTime).toBe('2026-10-28 20:00:00');

    await store.setDemoMapProduct('rain');
    expect(store.demoMapTimes.rain).toEqual({ originTime: '2026-10-28T08:00', validHour: 9 });
    expect(store.demoMapTimes.picking).toEqual({ originTime: '2026-10-28T20:00', validHour: 5 });
    expect(store.demoRunTime).toBe('2026-10-28T08:00');
    expect(store.hourly.status).toBe('ready');
    if (store.hourly.status === 'ready') expect(store.hourly.value.attributes.predictionTime).toBe('2026-10-28 08:00:00');

    await store.setDemoMapProduct('picking');
    expect(store.demoMapProduct).toBe('picking');
    expect(store.demoMapTimes.picking.validHour).toBe(5);
    expect(store.hourly.status).toBe('ready');
    if (store.hourly.status === 'ready') expect(store.hourly.value.attributes.predictionTime).toBe('2026-10-28 20:00:00');
  });

});
