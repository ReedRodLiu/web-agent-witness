import { createApp } from 'vue';
import { createPinia } from 'pinia';
import 'ant-design-vue/dist/reset.css';
import 'leaflet/dist/leaflet.css';
import 'vxe-table/lib/style.css';
import '../../src/styles.css';
import { VxeTable, VxeColumn } from 'vxe-table';
import App from '../../src/App.vue';
import { router } from '../../src/router';
import { createWeatherAdapter, type WeatherAdapter } from '../../src/adapter';
import { approvedFixtures } from '../../src/fixture-index';
import type { FixtureBundle } from '../../src/fixture-types';
import { createWeatherStore } from '../../src/store';
import type { DataResult, Forecast, ForecastProduct, GardenId } from '../../src/types';

const scenario = new URLSearchParams(location.search).get('scenario') ?? 'normal';
const fixtures = structuredClone(approvedFixtures) as FixtureBundle;

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('Synthetic fixture shape is invalid.');
  return value as Record<string, unknown>;
}

function forecastFixture(gardenId: string, product: ForecastProduct): Record<string, unknown> {
  const forecasts = record(fixtures.forecasts);
  const garden = record(forecasts[gardenId]);
  return record(garden[product]);
}

function observationFixture(stationCode: string): Record<string, unknown> {
  return record(record(fixtures.observations)[stationCode]);
}

if (scenario === 'http-error') forecastFixture('62', 'hourly').httpStatus = 503;
if (scenario === 'business-error') {
  const body = record(forecastFixture('62', 'hourly').body);
  body.code = 'E1';
}
if (scenario === 'invalid-source') {
  const body = record(forecastFixture('62', 'daily').body);
  const data = record(body.data);
  const point = record((data.datas as unknown[])[0]);
  delete point.tea_rainy24_value;
}
if (scenario === 'empty') {
  const obs = observationFixture('58722');
  const data = record(record(obs.body).data);
  data.rowCount = 0;
  data.fieldValues = [];
  const hourly = forecastFixture('79', 'hourly');
  const forecastData = record(record(hourly.body).data);
  forecastData.datas = [];
}

const source = createWeatherAdapter(fixtures);
type ForecastResult = DataResult<Forecast>;
const pending: { product: ForecastProduct; resolve: (result: ForecastResult) => void }[] = [];
let completed = 0;
const timeline: string[] = [];
let releaseButton: HTMLButtonElement | undefined;
let statusElement: HTMLElement | undefined;

function updateHarnessStatus() {
  if (!statusElement) return;
  statusElement.dataset.pendingCount = String(pending.length);
  statusElement.dataset.completedCount = String(completed);
  statusElement.dataset.timeline = timeline.join('|');
  statusElement.textContent = `Synthetic adapter · pending ${pending.length} · completed ${completed}`;
  if (releaseButton) releaseButton.disabled = pending.length === 0;
}

if (scenario === 'late-success' || scenario === 'late-failure') {
  const controls = document.createElement('aside');
  controls.id = 'test-only-harness-controls';
  controls.setAttribute('aria-label', '测试专用合成请求控制');
  controls.dataset.testHarness = 'synthetic';
  const heading = document.createElement('strong');
  heading.textContent = 'Synthetic acceptance harness';
  statusElement = document.createElement('span');
  statusElement.setAttribute('role', 'status');
  statusElement.dataset.testHarnessState = 'true';
  releaseButton = document.createElement('button');
  releaseButton.type = 'button';
  releaseButton.textContent = scenario === 'late-success' ? '释放77迟到成功' : '释放77迟到失败';
  releaseButton.disabled = true;
  releaseButton.addEventListener('click', async () => {
    const batch = pending.splice(0);
    timeline.push(`release-${scenario}:${batch.length}`);
    for (const request of batch) {
      const result: ForecastResult = scenario === 'late-failure'
        ? { status: 'error', message: 'Synthetic late failure released by the acceptance operator.' }
        : await source.loadForecast(77, request.product);
      request.resolve(result);
      completed += 1;
      timeline.push(`resolved-77-${request.product}:${result.status}`);
      updateHarnessStatus();
    }
  });
  controls.append(heading, statusElement, releaseButton);
  document.body.prepend(controls);
  updateHarnessStatus();
}

const adapter: WeatherAdapter = {
  listGardens: () => source.listGardens(),
  loadFixedContent: () => source.loadFixedContent(),
  loadIndexProducts: () => source.loadIndexProducts(),
  async loadObservation(gardenId: GardenId) {
    if (scenario === 'timeout' && gardenId === 62) return new Promise<never>(() => undefined);
    return source.loadObservation(gardenId);
  },
  async loadForecast(gardenId: GardenId, product: ForecastProduct, predictionTime?: string) {
    if (scenario === 'timeout' && gardenId === 62 && product === 'hourly') return new Promise<never>(() => undefined);
    if ((scenario === 'late-success' || scenario === 'late-failure') && gardenId === 77) {
      timeline.push(`pending-77-${product}`);
      return new Promise<ForecastResult>((resolve) => {
        pending.push({ product, resolve });
        updateHarnessStatus();
      });
    }
    return source.loadForecast(gardenId, product, predictionTime);
  },
};

const pinia = createPinia();
createWeatherStore({ adapter, requestDeadlineMs: scenario === 'timeout' ? 250 : 5_000 })(pinia);
const app = createApp(App);
app.use(pinia).use(router).use(VxeTable).use(VxeColumn).mount('#app');
