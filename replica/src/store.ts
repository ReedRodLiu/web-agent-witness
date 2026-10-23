import { defineStore } from 'pinia';
import { ref, type Ref } from 'vue';
import type { WeatherAdapter } from './adapter';
import { weatherAdapter } from './adapter';
import type { DataResult, FixedContent, Forecast, ForecastProduct, Garden, GardenId, IndexProducts, MapRegion, MapTimeSelection, Observation, PanelResult, TeaIndexProduct, WeatherGridProduct } from './types';

export type PanelName = 'observation' | ForecastProduct;

export interface WeatherStoreOptions {
  adapter?: WeatherAdapter;
  requestDeadlineMs?: number;
}

function withDeadline<T>(operation: () => Promise<DataResult<T>>, deadlineMs: number): Promise<DataResult<T>> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<DataResult<T>>((resolve) => {
    timer = setTimeout(() => resolve({ status: 'timeout' }), deadlineMs);
  });
  const result = Promise.resolve()
    .then(operation)
    .catch((): DataResult<T> => ({ status: 'error', message: 'Source request failed.' }));
  return Promise.race([result, timeout]).finally(() => clearTimeout(timer));
}

export function createWeatherStore(options: WeatherStoreOptions = {}) {
  const adapter = options.adapter ?? weatherAdapter;
  const deadlineMs = options.requestDeadlineMs ?? 5_000;
  if (!Number.isFinite(deadlineMs) || deadlineMs <= 0) throw new RangeError('requestDeadlineMs must be a positive finite number');

  return defineStore('weather-replica', () => {
    const gardenRegistry = ref<DataResult<readonly Garden[]>>({ status: 'notcaptured' });
    const fixedContent = ref<DataResult<FixedContent>>({ status: 'notcaptured' });
    const indexProducts = ref<DataResult<IndexProducts>>({ status: 'notcaptured' });
    const gardens = ref<readonly Garden[]>([]);
    const selectedGardenId = ref<GardenId>(79);
    const mapRegion = ref<MapRegion>('nanping');
    const mapBoundariesVisible = ref(true);
    const smartGardenVisible = ref(true);
    const weatherGridProduct = ref<WeatherGridProduct>('rain');
    const teaIndexProduct = ref<TeaIndexProduct>('making');
    const weatherGridTimes = ref<Record<WeatherGridProduct, MapTimeSelection>>({
      rain: { originTime: '2026-10-21T08:00', validTime: '' },
      tmax24: { originTime: '2026-10-21T08:00', validTime: '2026-10-21T08:00' },
      tmin24: { originTime: '2026-10-21T08:00', validTime: '2026-10-21T08:00' },
      '10uv24': { originTime: '2026-10-21T08:00', validTime: '2026-10-21T08:00' },
      rh2ma24: { originTime: '2026-10-21T08:00', validTime: '2026-10-21T08:00' },
    });
    const teaIndexTimes = ref<Record<TeaIndexProduct, MapTimeSelection>>({
      picking: { originTime: '2026-10-22T20:00', validTime: '2026-10-22T20:00' },
      making: { originTime: '2026-10-22T20:00', validTime: '2026-10-22T20:00' },
    });
    const observation = ref<PanelResult<Observation>>({ status: 'notcaptured' });
    const hourly = ref<PanelResult<Forecast>>({ status: 'notcaptured' });
    const hourlyRequestedPredictionTime = ref<string | null>(null);
    const daily = ref<PanelResult<Forecast>>({ status: 'notcaptured' });
    const twelveHour = ref<PanelResult<Forecast>>({ status: 'notcaptured' });
    const generations: Record<PanelName, number> = { observation: 0, hourly: 0, daily: 0, 'twelve-hour': 0 };
    let initialization: Promise<void> | undefined;

    async function loadPanel<T>(
      panel: PanelName,
      state: Ref<PanelResult<T>>,
      gardenId: GardenId,
      loader: () => Promise<DataResult<T>>,
    ): Promise<void> {
      const generation = ++generations[panel];
      state.value = { status: 'loading' };
      const result = await withDeadline(loader, deadlineMs);
      if (generation !== generations[panel] || selectedGardenId.value !== gardenId) return;
      state.value = result;
    }

    function loadSelectedGarden(gardenId: GardenId): Promise<void[]> {
      return Promise.all([
        loadPanel('observation', observation, gardenId, () => adapter.loadObservation(gardenId)),
        loadPanel('hourly', hourly, gardenId, () => adapter.loadForecast(gardenId, 'hourly')),
        loadPanel('daily', daily, gardenId, () => adapter.loadForecast(gardenId, 'daily')),
        loadPanel('twelve-hour', twelveHour, gardenId, () => adapter.loadForecast(gardenId, 'twelve-hour')),
      ]);
    }

    function initialize(): Promise<void> {
      if (initialization) return initialization;
      initialization = (async () => {
        try {
          fixedContent.value = adapter.loadFixedContent();
        } catch {
          fixedContent.value = { status: 'error', message: 'Fixed content adapter failed.' };
        }
        try {
          indexProducts.value = adapter.loadIndexProducts();
        } catch {
          indexProducts.value = { status: 'error', message: 'Index metadata adapter failed.' };
        }
        const result = adapter.listGardens();
        gardenRegistry.value = result;
        if (result.status !== 'ready') return;
        gardens.value = result.value;
        if (!result.value.some((garden) => garden.id === 79)) return;
        await loadSelectedGarden(79);
      })();
      return initialization;
    }

    function selectGarden(gardenId: GardenId): Promise<void[]> | Promise<void> {
      if (gardenId === selectedGardenId.value) return Promise.resolve();
      if (!gardens.value.some((garden) => garden.id === gardenId)) throw new RangeError('Garden is not in the loaded registry.');
      selectedGardenId.value = gardenId;
      hourlyRequestedPredictionTime.value = null;
      return loadSelectedGarden(gardenId);
    }

    function setMapRegion(region: MapRegion): void {
      mapRegion.value = region;
    }

    function setMapBoundariesVisible(visible: boolean): void {
      mapBoundariesVisible.value = visible;
    }

    function setSmartGardenVisible(visible: boolean): void {
      smartGardenVisible.value = visible;
    }

    function setWeatherGridProduct(product: WeatherGridProduct): void {
      weatherGridProduct.value = product;
    }

    function setTeaIndexProduct(product: TeaIndexProduct): void {
      teaIndexProduct.value = product;
    }

    function setWeatherGridTime(product: WeatherGridProduct, selection: MapTimeSelection): void {
      weatherGridTimes.value = { ...weatherGridTimes.value, [product]: { ...selection } };
    }

    function setTeaIndexTime(product: TeaIndexProduct, selection: MapTimeSelection): void {
      teaIndexTimes.value = { ...teaIndexTimes.value, [product]: { ...selection } };
    }

    function requestHourlyPredictionTime(predictionTime: string): Promise<void> {
      if (hourly.value.status === 'ready' && hourly.value.value.attributes.predictionTime === predictionTime) return Promise.resolve();
      if ((hourly.value.status === 'loading' || hourly.value.status === 'notcaptured')
        && hourlyRequestedPredictionTime.value === predictionTime) return Promise.resolve();
      const gardenId = selectedGardenId.value;
      hourlyRequestedPredictionTime.value = predictionTime;
      return loadPanel('hourly', hourly, gardenId, () => adapter.loadForecast(gardenId, 'hourly', predictionTime));
    }

    return {
      gardenRegistry,
      fixedContent,
      indexProducts,
      gardens,
      selectedGardenId,
      mapRegion,
      mapBoundariesVisible,
      smartGardenVisible,
      weatherGridProduct,
      teaIndexProduct,
      weatherGridTimes,
      teaIndexTimes,
      setMapRegion,
      setMapBoundariesVisible,
      setSmartGardenVisible,
      setWeatherGridProduct,
      setTeaIndexProduct,
      setWeatherGridTime,
      setTeaIndexTime,
      observation,
      hourly,
      hourlyRequestedPredictionTime,
      daily,
      twelveHour,
      initialize,
      selectGarden,
      requestHourlyPredictionTime,
    };
  });
}

export const useWeatherStore = createWeatherStore();
