import { defineStore } from 'pinia';
import { ref, type Ref } from 'vue';
import type { WeatherAdapter } from './adapter';
import { weatherAdapter } from './adapter';
import {
  DEMO_RUN_TIMES,
  demoWeatherAdapter,
  normalizeDemoRunTime,
  type DemoMapProduct,
  type DemoRunTime,
} from './demo-model';
import type {
  DataResult,
  FixedContent,
  Forecast,
  ForecastProduct,
  Garden,
  GardenId,
  IndexProducts,
  MapRegion,
  MapTimeSelection,
  Observation,
  PanelResult,
  TeaIndexProduct,
  WeatherDataMode,
  WeatherGridProduct,
} from './types';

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
  const sourceAdapter = options.adapter ?? weatherAdapter;
  const deadlineMs = options.requestDeadlineMs ?? 5_000;
  if (!Number.isFinite(deadlineMs) || deadlineMs <= 0) throw new RangeError('requestDeadlineMs must be a positive finite number');

  return defineStore('weather-replica', () => {
    const gardenRegistry = ref<DataResult<readonly Garden[]>>({ status: 'notcaptured' });
    const fixedContent = ref<DataResult<FixedContent>>({ status: 'notcaptured' });
    const indexProducts = ref<DataResult<IndexProducts>>({ status: 'notcaptured' });
    const gardens = ref<readonly Garden[]>([]);
    const selectedGardenId = ref<GardenId>(79);
    const dataMode = ref<WeatherDataMode>('source');
    const mapRegion = ref<MapRegion>('nanping');
    const mapBoundariesVisible = ref(true);
    const smartGardenVisible = ref(true);
    const weatherGridProduct = ref<WeatherGridProduct>('rain');
    const teaIndexProduct = ref<TeaIndexProduct>('making');
    const demoMapProduct = ref<DemoMapProduct>('rain');
    const demoRunTime = ref<DemoRunTime>(DEMO_RUN_TIMES[0]);
    const demoMapTimes = ref<Record<DemoMapProduct, { originTime: DemoRunTime; validHour: number }>>({
      rain: { originTime: DEMO_RUN_TIMES[0], validHour: 3 },
      tmax24: { originTime: DEMO_RUN_TIMES[0], validHour: 0 },
      tmin24: { originTime: DEMO_RUN_TIMES[0], validHour: 0 },
      '10uv24': { originTime: DEMO_RUN_TIMES[0], validHour: 0 },
      rh2ma24: { originTime: DEMO_RUN_TIMES[0], validHour: 0 },
      picking: { originTime: DEMO_RUN_TIMES[0], validHour: 0 },
      making: { originTime: DEMO_RUN_TIMES[0], validHour: 0 },
    });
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
    let activeAdapter = sourceAdapter;
    let initialization: Promise<void> | undefined;
    let initializationMode: WeatherDataMode | undefined;
    let loadId = 0;

    async function loadPanel<T>(
      panel: PanelName,
      state: Ref<PanelResult<T>>,
      gardenId: GardenId,
      loader: () => Promise<DataResult<T>>,
    ): Promise<void> {
      const generation = ++generations[panel];
      const mode = dataMode.value;
      state.value = { status: 'loading' };
      const result = await withDeadline(loader, deadlineMs);
      if (generation !== generations[panel] || dataMode.value !== mode || selectedGardenId.value !== gardenId) return;
      state.value = result;
    }

    function loadSelectedGarden(gardenId: GardenId): Promise<void[]> {
      const adapter = activeAdapter;
      const mode = dataMode.value;
      const predictionTime = mode === 'demo' ? demoRunTime.value : undefined;
      const loadForecast = (product: ForecastProduct) => mode === 'demo'
        ? adapter.loadForecast(gardenId, product, predictionTime)
        : adapter.loadForecast(gardenId, product);
      return Promise.all([
        loadPanel('observation', observation, gardenId, () => adapter.loadObservation(gardenId)),
        loadPanel('hourly', hourly, gardenId, () => loadForecast('hourly')),
        loadPanel('daily', daily, gardenId, () => loadForecast('daily')),
        loadPanel('twelve-hour', twelveHour, gardenId, () => loadForecast('twelve-hour')),
      ]);
    }

    function clearPanels(): void {
      for (const panel of Object.keys(generations) as PanelName[]) generations[panel] += 1;
      observation.value = { status: 'notcaptured' };
      hourly.value = { status: 'notcaptured' };
      daily.value = { status: 'notcaptured' };
      twelveHour.value = { status: 'notcaptured' };
      hourlyRequestedPredictionTime.value = null;
    }

    function loadMode(mode: WeatherDataMode): Promise<void> {
      const currentLoad = ++loadId;
      const adapter = mode === 'demo' ? demoWeatherAdapter : sourceAdapter;
      activeAdapter = adapter;
      dataMode.value = mode;
      initializationMode = mode;
      clearPanels();
      gardenRegistry.value = { status: 'notcaptured' };
      fixedContent.value = { status: 'notcaptured' };
      indexProducts.value = { status: 'notcaptured' };
      gardens.value = [];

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
      let registry: DataResult<readonly Garden[]>;
      try {
        registry = adapter.listGardens();
      } catch {
        registry = { status: 'error', message: 'Garden registry adapter failed.' };
      }
      if (currentLoad !== loadId) return Promise.resolve();
      gardenRegistry.value = registry;
      if (registry.status !== 'ready') {
        initialization = Promise.resolve();
        return initialization;
      }
      gardens.value = registry.value;
      if (!registry.value.some((garden) => garden.id === selectedGardenId.value)) {
        selectedGardenId.value = registry.value.some((garden) => garden.id === 79) ? 79 : registry.value[0]?.id ?? 79;
      }
      const pending = registry.value.some((garden) => garden.id === selectedGardenId.value)
        ? loadSelectedGarden(selectedGardenId.value).then(() => undefined)
        : Promise.resolve();
      initialization = pending.then(() => {
        if (currentLoad === loadId) initializationMode = mode;
      });
      return initialization;
    }

    function initialize(): Promise<void> {
      if (initialization && initializationMode === dataMode.value) return initialization;
      return loadMode(dataMode.value);
    }

    function switchDataMode(mode: WeatherDataMode): Promise<void> {
      if (initialization && initializationMode === mode) return initialization;
      return loadMode(mode);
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

    function setDemoRunTime(runTime: string): Promise<void> {
      const normalized = normalizeDemoRunTime(runTime);
      if (normalized !== runTime) throw new RangeError('Demo run time must be one of the two fixed batches.');
      demoRunTime.value = normalized;
      demoMapTimes.value = {
        ...demoMapTimes.value,
        [demoMapProduct.value]: { ...demoMapTimes.value[demoMapProduct.value], originTime: normalized },
      };
      if (dataMode.value !== 'demo' || initializationMode !== 'demo') return Promise.resolve();
      return loadSelectedGarden(selectedGardenId.value).then(() => undefined);
    }

    function setDemoMapProduct(product: DemoMapProduct): Promise<void> {
      demoMapProduct.value = product;
      const selection = demoMapTimes.value[product];
      if (selection.originTime !== demoRunTime.value) return setDemoRunTime(selection.originTime);
      return Promise.resolve();
    }

    function setDemoMapTime(product: DemoMapProduct, selection: { originTime: string; validHour: number }): Promise<void> {
      const normalized = normalizeDemoRunTime(selection.originTime);
      if (normalized !== selection.originTime || !Number.isInteger(selection.validHour) || selection.validHour < 0 || selection.validHour > 23) {
        throw new RangeError('Demo map time must use a fixed batch and an hour from 0 through 23.');
      }
      demoMapTimes.value = { ...demoMapTimes.value, [product]: { originTime: normalized, validHour: selection.validHour } };
      if (product === demoMapProduct.value && demoRunTime.value !== normalized) return setDemoRunTime(normalized);
      return Promise.resolve();
    }

    function requestHourlyPredictionTime(predictionTime: string): Promise<void> {
      if (hourly.value.status === 'ready' && hourly.value.value.attributes.predictionTime === predictionTime) return Promise.resolve();
      if ((hourly.value.status === 'loading' || hourly.value.status === 'notcaptured')
        && hourlyRequestedPredictionTime.value === predictionTime) return Promise.resolve();
      const gardenId = selectedGardenId.value;
      hourlyRequestedPredictionTime.value = predictionTime;
      return loadPanel('hourly', hourly, gardenId, () => activeAdapter.loadForecast(gardenId, 'hourly', predictionTime));
    }

    return {
      gardenRegistry,
      fixedContent,
      indexProducts,
      gardens,
      selectedGardenId,
      dataMode,
      demoRunTime,
      demoMapProduct,
      demoMapTimes,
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
      setDemoRunTime,
      setDemoMapProduct,
      setDemoMapTime,
      switchDataMode,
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
