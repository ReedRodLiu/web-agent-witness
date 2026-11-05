<script setup lang="ts">
import { stageForDate } from '../calendar-stage';
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { VxeColumn, VxeTable } from 'vxe-table';
import WorkbenchMap from '../components/WorkbenchMap.vue';
import FiveDayTemperatureChart from '../components/FiveDayTemperatureChart.vue';
import { buildDemoAdvice, DEMO_LEGENDS, DEMO_MAP_PRODUCTS, DEMO_PROVENANCE, DEMO_RUN_TIMES, getDemoMapValueForGarden } from '../demo-model';
import { buildFiveDayRows, buildHourlyRows, buildTwelveHourWeatherSlots, sourceTimeKey } from '../forecast-view-model';
import type { FiveDayForecastRow, HourlyForecastRow } from '../forecast-view-model';
import { useWeatherStore } from '../store';
import type { Garden } from '../types';
import { buildAdviceText, buildForecastCsv, safeGardenFilename } from '../workbench-export';
import '../workbench.css';

const store = useWeatherStore();
const mapRef = ref<InstanceType<typeof WorkbenchMap>>();
const mapBasemap = ref<'terrain' | 'light' | 'dark'>('terrain');
const activeTab = ref<'forecast' | 'calendar' | 'guide'>('forecast');
const playbackTimer = ref<ReturnType<typeof setInterval>>();
const shellClock = ref(new Date());
const mapLifecycle = ref<'loading' | 'ready' | 'error'>('loading');
const mapVisualReady = ref(false);
const mapMotion = ref(false);
const chartLifecycle = ref<'loading' | 'ready' | 'error'>('loading');
const visualReady = ref(false);
let visualGeneration = 0;
let firstPaintFrame: number | undefined;
let settledPaintFrame: number | undefined;
let shellClockTimer: ReturnType<typeof setInterval> | undefined;
const hourlyTableWrap = ref<HTMLDivElement | null>(null);
const hourlyTable = ref<{ scrollTo: (position: { top?: number; left?: number }) => Promise<void> }>();
const hourlyTableRefBinding: Record<string, unknown> = { ref: hourlyTable };
const hourlyScrollReady = ref(true);
let hourlyScrollGeneration = 0;
const summaryDialog = ref<HTMLDialogElement | null>(null);
const closeSummaryButton = ref<HTMLButtonElement | null>(null);
const summaryTrigger = ref<HTMLButtonElement | null>(null);

const currentGarden = computed(() => store.gardens.find((garden) => garden.id === store.selectedGardenId));
const currentIntroduction = computed(() => store.fixedContent.status === 'ready'
  ? store.fixedContent.value.introductions.find((item) => item.id === store.selectedGardenId)
  : undefined);
const selectedTime = computed(() => store.demoMapTimes[store.demoMapProduct]);
const selectedHour = computed(() => selectedTime.value.validHour);
const selectedRun = computed(() => selectedTime.value.originTime);
const mapValue = computed(() => currentGarden.value
  ? getDemoMapValueForGarden(currentGarden.value, store.demoMapProduct, selectedRun.value, selectedHour.value)
  : undefined);
const advice = computed(() => currentGarden.value
  ? buildDemoAdvice(currentGarden.value, selectedRun.value, selectedHour.value)
  : undefined);
const hourlyRows = computed<HourlyForecastRow[]>(() => {
  if (store.hourly.status !== 'ready') return [];
  const result = buildHourlyRows(store.hourly.value);
  return result.status === 'ready' ? [...result.value] : [];
});
const dailyRows = computed<readonly FiveDayForecastRow[]>(() => {
  if (store.daily.status !== 'ready') return [];
  const result = buildFiveDayRows(store.daily.value);
  return result.status === 'ready' ? result.value : [];
});
const twelveHourSlots = computed(() => {
  if (store.daily.status !== 'ready' || store.twelveHour.status !== 'ready') return [];
  const result = buildTwelveHourWeatherSlots(store.daily.value, store.twelveHour.value);
  return result.status === 'ready' ? result.value : [];
});
const selectedForecast = computed(() => hourlyRows.value.find((row) => row.sourceIndex === selectedHour.value));
const hourlyDataKey = computed(() => store.hourly.status === 'ready' ? sourceTimeKey(store.hourly.value) : '');
const currentObservation = computed(() => store.observation.status === 'ready' ? store.observation.value : undefined);
const firstDayRisk = computed(() => dailyRows.value[0]?.riskSummary ?? '正在整理固定演示风险');
const currentStage = computed(() => {
  const content = store.fixedContent;
  if (content.status !== 'ready') return undefined;
  return stageForDate(content.value.teaCalendar, shellClock.value);
});
const selectedProduct = computed(() => DEMO_MAP_PRODUCTS.find((product) => product.id === store.demoMapProduct));
const mapLegend = computed(() => DEMO_LEGENDS[store.demoMapProduct]);
const productChoices = computed(() => DEMO_MAP_PRODUCTS);
const appSettled = computed(() => {
  const states = [store.gardenRegistry, store.fixedContent, store.indexProducts, store.observation, store.hourly, store.daily, store.twelveHour];
  return states.every((result) => result.status !== 'notcaptured' && result.status !== 'loading');
});
const chartRequired = computed(() => activeTab.value === 'forecast' && dailyRows.value.length > 0);
const visualStateKey = computed(() => JSON.stringify({
  dataMode: store.dataMode,
  selectedGardenId: store.selectedGardenId,
  mapRegion: store.mapRegion,
  mapBoundariesVisible: store.mapBoundariesVisible,
  smartGardenVisible: store.smartGardenVisible,
  demoMapProduct: store.demoMapProduct,
  demoMapTimes: store.demoMapTimes,
  mapBasemap: mapBasemap.value,
  activeTab: activeTab.value,
  hourlyDatasetKey: hourlyDataKey.value,
  panelStates: [store.gardenRegistry.status, store.fixedContent.status, store.indexProducts.status,
    store.observation.status, store.hourly.status, store.daily.status, store.twelveHour.status],
  mapLifecycle: mapLifecycle.value,
  mapVisualReady: mapVisualReady.value,
  mapMotion: mapMotion.value,
  hourlyScrollReady: hourlyScrollReady.value,
  chartLifecycle: chartRequired.value ? chartLifecycle.value : 'not-required',
}));

function cancelVisualFrames() {
  if (firstPaintFrame !== undefined) cancelAnimationFrame(firstPaintFrame);
  if (settledPaintFrame !== undefined) cancelAnimationFrame(settledPaintFrame);
  firstPaintFrame = undefined;
  settledPaintFrame = undefined;
}

function canMarkVisualReady() {
  return appSettled.value && mapLifecycle.value !== 'loading' && mapVisualReady.value && !mapMotion.value && hourlyScrollReady.value
    && (!chartRequired.value || chartLifecycle.value !== 'loading');
}

function resetVisualReadiness() {
  const generation = ++visualGeneration;
  cancelVisualFrames();
  visualReady.value = false;
  if (!canMarkVisualReady()) return;
  void nextTick().then(() => {
    if (generation !== visualGeneration || !canMarkVisualReady()) return;
    firstPaintFrame = requestAnimationFrame(() => {
      firstPaintFrame = undefined;
      if (generation !== visualGeneration || !canMarkVisualReady()) return;
      settledPaintFrame = requestAnimationFrame(() => {
        settledPaintFrame = undefined;
        if (generation === visualGeneration && canMarkVisualReady()) visualReady.value = true;
      });
    });
  });
}

function onMapState(state: 'loading' | 'ready' | 'error') {
  mapLifecycle.value = state;
  resetVisualReadiness();
}

function onMapVisualReady(ready: boolean) {
  mapVisualReady.value = ready;
  resetVisualReadiness();
}

function onMapMotion(moving: boolean) {
  mapMotion.value = moving;
  if (moving) mapVisualReady.value = false;
  resetVisualReadiness();
}

function onChartState(state: 'loading' | 'ready' | 'error') {
  chartLifecycle.value = state;
  resetVisualReadiness();
}

watch(visualStateKey, resetVisualReadiness, { flush: 'sync' });

let lastHourlyDataKey = '';
const nextPaintFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
watch(hourlyDataKey, (next) => {
  if (!next) return;
  const resetScroll = lastHourlyDataKey !== '' && next !== lastHourlyDataKey;
  lastHourlyDataKey = next;
  if (!resetScroll) return;
  const generation = ++hourlyScrollGeneration;
  hourlyScrollReady.value = false;
  void nextTick().then(nextPaintFrame).then(async () => {
    if (generation !== hourlyScrollGeneration) return;
    await hourlyTable.value?.scrollTo({ top: 0, left: 0 });
    await nextTick();
    await nextPaintFrame();
    if (generation !== hourlyScrollGeneration) return;
    hourlyTableWrap.value?.querySelector<HTMLElement>('.vxe-table--body-inner-wrapper')?.scrollTo({ top: 0, left: 0 });
    await nextPaintFrame();
    if (generation === hourlyScrollGeneration) hourlyScrollReady.value = true;
  });
}, { flush: 'post' });

function formatShellDate(value: Date): string {
  return new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' }).format(value);
}

function formatShellClock(value: Date): string {
  return new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(value);
}

function formatRun(value: string): string {
  return value.replace('T', ' ');
}

function changeGarden(id: number) {
  const garden = store.gardens.find((item) => item.id === id);
  if (garden) void store.selectGarden(garden.id);
}

function setProduct(product: (typeof DEMO_MAP_PRODUCTS)[number]['id']) {
  void store.setDemoMapProduct(product);
}

function setRun(value: string) {
  void store.setDemoMapTime(store.demoMapProduct, { ...selectedTime.value, originTime: value });
}

function setHour(value: number) {
  void store.setDemoMapTime(store.demoMapProduct, { ...selectedTime.value, validHour: value });
}

function moveHour(delta: number) {
  const next = Math.max(0, Math.min(23, selectedHour.value + delta));
  if (next !== selectedHour.value) setHour(next);
}

function togglePlayback() {
  if (playbackTimer.value !== undefined) {
    clearInterval(playbackTimer.value);
    playbackTimer.value = undefined;
    return;
  }
  if (selectedHour.value >= 23) setHour(0);
  playbackTimer.value = setInterval(() => {
    if (selectedHour.value >= 23) {
      if (playbackTimer.value !== undefined) clearInterval(playbackTimer.value);
      playbackTimer.value = undefined;
      return;
    }
    setHour(selectedHour.value + 1);
  }, 1_000);
}

function locateGarden() {
  mapRef.value?.locateGarden();
}

function resetMapView() {
  mapRef.value?.resetView();
}

function selectedRiskItems(row: FiveDayForecastRow) {
  return row.risks.filter((risk) => (risk.value ?? 0) > 0);
}

function openSummary(event: MouseEvent) {
  summaryTrigger.value = event.currentTarget as HTMLButtonElement;
  summaryDialog.value?.showModal();
  requestAnimationFrame(() => closeSummaryButton.value?.focus());
}

function closeSummary() {
  summaryDialog.value?.close();
}

function restoreSummaryFocus() {
  summaryTrigger.value?.focus();
}

function downloadText(content: string, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function downloadAdvice() {
  if (!currentGarden.value || !advice.value || !selectedForecast.value) return;
  downloadText(
    buildAdviceText(currentGarden.value, selectedRun.value, selectedHour.value, advice.value, selectedForecast.value),
    safeGardenFilename(currentGarden.value, '作业建议', 'txt'),
    'text/plain;charset=utf-8',
  );
}

function downloadForecast() {
  if (!currentGarden.value) return;
  const csv = buildForecastCsv(currentGarden.value, selectedRun.value, selectedHour.value, hourlyRows.value, dailyRows.value);
  downloadText(csv, safeGardenFilename(currentGarden.value, '预报', 'csv'), 'text/csv;charset=utf-8');
}

function triggerSummaryDownload() {
  if (!currentGarden.value || !advice.value || !selectedForecast.value) return;
  downloadText(
    buildAdviceText(currentGarden.value, selectedRun.value, selectedHour.value, advice.value, selectedForecast.value),
    safeGardenFilename(currentGarden.value, '作业建议', 'txt'),
    'text/plain;charset=utf-8',
  );
}

function setMode(mode: 'source' | 'demo') {
  void store.switchDataMode(mode);
}

onMounted(() => {
  document.title = '茶园气象工作台 · 南平茶园气象';
  if (store.gardenRegistry.status === 'notcaptured' && store.mapRegion === 'nanping') store.setMapRegion('wuyishan');
  setMode('demo');
  shellClockTimer = setInterval(() => { shellClock.value = new Date(); }, 1_000);
});

onUnmounted(() => {
  if (playbackTimer.value !== undefined) clearInterval(playbackTimer.value);
  if (shellClockTimer !== undefined) clearInterval(shellClockTimer);
  cancelVisualFrames();
  hourlyScrollGeneration += 1;
});
</script>

<template>
  <div
    class="workbench-shell"
    v-bind="{
      'data-settled': appSettled ? 'true' : 'false',
      'data-visual-ready': visualReady ? 'true' : 'false',
      'data-map-motion': mapMotion ? 'true' : 'false',
      'data-chart-render-state': chartLifecycle,
      'data-visual-state': !appSettled ? 'loading' : visualReady ? (mapLifecycle === 'error' || chartLifecycle === 'error' ? 'settled-with-render-error' : 'settled') : 'settled-awaiting-paint',
    }"
  >
    <header class="workbench-header">
      <RouterLink class="workbench-brand" to="/workbench" aria-label="茶园气象工作台首页">
        <span class="brand-mark" aria-hidden="true">茶</span>
        <span>
          <strong>南平茶园气象</strong>
          <small>园区作业工作台</small>
        </span>
      </RouterLink>
      <div class="provenance-banner" role="status">
        <span class="provenance-dot" aria-hidden="true"></span>
        <strong>{{ DEMO_PROVENANCE }}</strong>
        <span>2026 年 10 月 28 日</span>
      </div>
      <div class="shell-clock" aria-label="本机时钟，与演示数据独立">
        <small>本机日期与时间 · 独立于演示数据</small><time>{{ formatShellDate(shellClock) }} · {{ formatShellClock(shellClock) }}</time>
      </div>
      <nav aria-label="页面导航" class="workbench-nav">
        <RouterLink to="/workbench" aria-current="page">工作台</RouterLink>
        <RouterLink to="/monitoring">采集档案</RouterLink>
      </nav>
    </header>

    <main class="workbench-main">
      <section class="workbench-title-row" aria-labelledby="workbench-title">
        <div>
          <p class="eyebrow">TEA GARDEN OPERATIONS · NANPING</p>
          <h1 id="workbench-title">茶园气象工作台</h1>
          <p class="title-subtitle">把园区实况、天气变化和采制安排放在同一张工作图上。</p>
        </div>
        <div class="daily-stamp">
          <span>演示日期</span>
          <strong>2026.10.28</strong>
          <small>所有数据固定，不自动刷新</small>
        </div>
      </section>

      <section class="workbench-overview" aria-label="茶园地图与当前园区">
        <section class="workbench-card map-card" aria-labelledby="map-title">
          <div class="card-heading map-card-heading">
            <div>
              <p class="eyebrow">LOCAL MAP · SIMULATED FIELD</p>
              <h2 id="map-title">南平茶园天气场</h2>
              <p class="card-subtitle">真实本地行政边界 · 天气色场为原创演示</p>
            </div>
            <div class="map-status-chip"><span></span>本地地图已授权</div>
          </div>

          <div class="map-control-strip">
            <fieldset class="segmented-control" aria-label="地图范围">
              <legend>地图范围</legend>
              <label><input type="radio" name="map-region" :checked="store.mapRegion === 'wuyishan'" @change="store.setMapRegion('wuyishan')"><span>武夷山市</span></label>
              <label><input type="radio" name="map-region" :checked="store.mapRegion === 'nanping'" @change="store.setMapRegion('nanping')"><span>南平全市</span></label>
            </fieldset>
            <div class="map-layer-toggles" role="group" aria-label="地图图层">
              <label><input type="checkbox" :checked="store.mapBoundariesVisible" @change="store.setMapBoundariesVisible(($event.target as HTMLInputElement).checked)">行政边界</label>
              <label><input type="checkbox" :checked="store.smartGardenVisible" @change="store.setSmartGardenVisible(($event.target as HTMLInputElement).checked)">茶园标记</label>
            </div>
          </div>

          <div class="map-control-strip map-control-strip--lower">
            <fieldset class="segmented-control basemap-control" aria-label="本地底图样式">
              <legend>本地底图</legend>
              <label><input type="radio" name="basemap-style" :checked="mapBasemap === 'terrain'" @change="mapBasemap = 'terrain'"><span>地形示意</span></label>
              <label><input type="radio" name="basemap-style" :checked="mapBasemap === 'light'" @change="mapBasemap = 'light'"><span>浅色</span></label>
              <label><input type="radio" name="basemap-style" :checked="mapBasemap === 'dark'" @change="mapBasemap = 'dark'"><span>深色</span></label>
            </fieldset>
            <div class="map-view-actions">
              <button type="button" class="quiet-button" @click="locateGarden">定位当前茶园</button>
              <button type="button" class="quiet-button" @click="resetMapView">重置地图</button>
            </div>
          </div>

          <WorkbenchMap
            ref="mapRef"
            :basemap="mapBasemap"
            @map-state="onMapState"
            @visual-ready="onMapVisualReady"
            @map-motion="onMapMotion"
          />
          <div class="map-caption">
            <span>地形底图为原创示意，不代表真实高程；色斑为离线模型结果，不是卫星或实况雷达。</span>
            <strong v-if="mapValue">{{ selectedProduct?.label }} · {{ mapValue.value }} {{ mapValue.unit }} · {{ mapValue.validTime }}</strong>
          </div>

          <div class="product-picker">
            <div class="product-picker-heading">
              <strong>天气与茶事图层</strong>
              <span>切换图层会保留该产品的起报和有效时次</span>
            </div>
            <div class="product-buttons" role="group" aria-label="地图天气与指数产品">
              <button
                v-for="product in productChoices"
                :key="product.id"
                type="button"
                :aria-pressed="store.demoMapProduct === product.id"
                :class="{ 'is-active': store.demoMapProduct === product.id }"
                @click="setProduct(product.id)"
              >{{ product.label }}</button>
            </div>
          </div>

          <div class="map-legend-panel" aria-label="当前地图图例">
            <div class="map-legend-heading"><strong>{{ selectedProduct?.label }}</strong><span>{{ selectedProduct?.unit }} · 离线插值演示</span></div>
            <div class="map-legend-stops">
              <span v-for="stop in mapLegend" :key="stop.label"><i :style="{ backgroundColor: stop.color }"></i>{{ stop.label }}</span>
            </div>
            <span class="selected-map-sample">当前茶园 {{ mapValue?.value ?? '—' }} {{ mapValue?.unit ?? '' }} · {{ mapValue?.validTime ?? '—' }}</span>
          </div>

          <div class="time-controller">
            <div class="run-picker">
              <span>固定起报</span>
              <div role="group" aria-label="选择演示起报批次">
                <button
                  v-for="run in DEMO_RUN_TIMES"
                  :key="run"
                  type="button"
                  :aria-pressed="selectedRun === run"
                  :class="{ 'is-active': selectedRun === run }"
                  @click="setRun(run)"
                >{{ formatRun(run) }}</button>
              </div>
            </div>
            <div class="timeline-head">
              <strong>有效时次</strong>
              <time>{{ mapValue?.validTime ?? '—' }}</time>
              <span>{{ selectedHour + 1 }} / 24 小时</span>
            </div>
            <div class="timeline-controls">
              <button type="button" class="icon-button" aria-label="前一小时" :disabled="selectedHour === 0" @click="moveHour(-1)">−</button>
              <input
                type="range"
                min="0"
                max="23"
                step="1"
                :value="selectedHour"
                aria-label="有效时次滑块"
                @input="setHour(Number(($event.target as HTMLInputElement).value))"
              >
              <button type="button" class="icon-button" aria-label="后一小时" :disabled="selectedHour === 23" @click="moveHour(1)">+</button>
              <button type="button" class="play-button" :aria-pressed="playbackTimer !== undefined" @click="togglePlayback">{{ playbackTimer === undefined ? '▶ 播放' : 'Ⅱ 暂停' }}</button>
            </div>
            <div class="timeline-labels"><span>起报 {{ formatRun(selectedRun) }}</span><span>固定 24 小时 · 主动播放才推进</span></div>
          </div>
        </section>

        <aside class="workbench-card current-garden-card" aria-labelledby="garden-heading">
          <div class="card-heading">
            <div>
              <p class="eyebrow">GARDEN STATUS</p>
              <h2 id="garden-heading">当前茶园</h2>
            </div>
            <span class="current-badge">园区 {{ store.selectedGardenId }}</span>
          </div>
          <fieldset class="garden-picker">
            <legend>选择茶园 · 方向键可切换</legend>
            <label
              v-for="garden in store.gardens"
              :key="garden.id"
              :class="{ 'is-selected': store.selectedGardenId === garden.id }"
            >
              <input type="radio" name="selected-garden" :value="garden.id" :checked="store.selectedGardenId === garden.id" @change="changeGarden(garden.id)">
              <span><strong>{{ garden.id }}</strong><small>{{ garden.name.trim().replace('茶园', '') }}</small></span>
            </label>
          </fieldset>

          <div v-if="currentGarden" class="garden-detail">
            <div class="garden-title-line">
              <div>
                <span class="detail-kicker">茶园登记</span>
                <h3>{{ currentGarden.name.trim() }}</h3>
              </div>
              <span class="station-pill">{{ currentGarden.stationCode }}</span>
            </div>
            <p class="garden-coordinates">登记坐标 {{ currentGarden.longitude }}, {{ currentGarden.latitude }}</p>
            <details class="garden-intro">
              <summary>查看园区简介</summary>
              <p>{{ currentIntroduction?.text ?? '演示页面复用已登记园区资料。' }}</p>
            </details>
          </div>

          <div class="observation-summary" aria-label="固定演示实况">
            <div class="observation-summary-heading"><strong>演示实况</strong><span>固定快照 · 08:00</span></div>
            <div class="observation-primary">
              <span class="weather-symbol" aria-hidden="true">☁</span>
              <strong>{{ currentObservation?.measurements.airtemp_current_value ?? '—' }}<small>℃</small></strong>
              <span>{{ currentObservation?.measurements.rh_current_value ?? '—' }}% 湿度</span>
            </div>
            <div class="observation-metrics">
              <div><span>能见度</span><strong>{{ currentObservation?.measurements.vis_min_1h_value ?? '—' }} km</strong></div>
              <div><span>风速</span><strong>{{ currentObservation?.measurements.wind_current_speed_value ?? '—' }} m/s</strong></div>
              <div><span>近 1 小时降水</span><strong>{{ currentObservation?.measurements.rain_sum_1h_value ?? '—' }} mm</strong></div>
            </div>
            <p class="station-note">{{ currentGarden?.stationCode === 'F9271' ? '茶园 75 与 62 共用 F9271 实况站；点预报仍按各自坐标独立。' : '实况仅对应当前茶园登记站。' }}</p>
          </div>

          <div class="risk-summary" :class="{ 'has-risk': advice?.riskLabel === '需留意' }">
            <div class="risk-summary-heading"><strong>天气风险提示</strong><span>{{ advice?.riskLabel ?? '—' }}</span></div>
            <p>{{ advice?.riskDetails ?? firstDayRisk }}</p>
            <small>五天风险字段由同一固定预报模型计算。</small>
          </div>

          <figure class="tea-illustration">
            <svg viewBox="0 0 560 220" role="img" aria-labelledby="tea-illustration-title tea-illustration-desc">
              <title id="tea-illustration-title">原创茶园示意插图</title>
              <desc id="tea-illustration-desc">山坡上的茶垄、茶树与清晨云层，为工作台原创示意图，不是实拍照片。</desc>
              <defs>
                <linearGradient id="tea-sky" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#dfead7"/><stop offset="1" stop-color="#f5f3df"/></linearGradient>
                <linearGradient id="tea-hill" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#709979"/><stop offset="1" stop-color="#345f4a"/></linearGradient>
              </defs>
              <rect width="560" height="220" rx="18" fill="url(#tea-sky)"/>
              <path d="M0 126C81 96 132 113 198 91s122-3 180 24 101 18 182-2v107H0z" fill="#abc49c"/>
              <path d="M0 159c94-39 179-30 272-3s185 33 288-10v74H0z" fill="url(#tea-hill)"/>
              <g fill="none" stroke="#d1dfb1" stroke-width="5" opacity=".78">
                <path d="M8 205c104-49 182-55 288-29s163 27 255-11"/>
                <path d="M8 219c110-48 187-50 285-24s164 23 253-12"/>
                <path d="M77 173c70-29 126-34 199-20"/>
                <path d="M294 184c73 19 140 23 211 0"/>
              </g>
              <g fill="#3b7255">
                <path d="M75 132c-19-16-11-38 6-43 1-23 31-25 41-8 25-5 37 25 20 40 4 19-15 27-32 21-13 11-32 5-35-10z"/>
                <path d="M147 144c-17-14-11-34 5-38 2-20 27-22 36-7 22-4 32 22 17 35 3 17-14 24-28 18-11 9-27 4-30-8z"/>
                <path d="M412 129c-15-13-9-31 5-35 2-19 25-20 32-6 19-4 28 20 15 31 3 16-12 22-25 17-10 8-25 4-27-7z"/>
                <path d="M470 146c-14-11-8-27 4-31 1-16 21-18 27-5 16-3 24 17 13 27 2 14-10 19-21 15-9 7-21 4-23-6z"/>
              </g>
              <g fill="#c9dfb2">
                <ellipse cx="103" cy="93" rx="19" ry="10"/><ellipse cx="132" cy="106" rx="15" ry="8"/>
                <ellipse cx="440" cy="91" rx="17" ry="9"/><ellipse cx="464" cy="101" rx="13" ry="7"/>
              </g>
            </svg>
            <figcaption>原创插图 · 茶园地貌示意，不是实拍影像</figcaption>
          </figure>
        </aside>
      </section>

      <section class="workbench-card suitability-panel" aria-labelledby="suitability-title">
        <div class="card-heading">
          <div><p class="eyebrow">FIELDWORK WINDOW</p><h2 id="suitability-title">采摘与制茶建议</h2></div>
          <span class="demo-tag">规则评分 · 演示</span>
        </div>
        <div class="suitability-grid">
          <article class="suitability-item picking">
            <div class="suitability-glyph" aria-hidden="true">采</div>
            <div class="suitability-copy"><h3>采摘适宜度</h3><p>{{ advice?.pickingText ?? '正在计算' }}</p></div>
            <div class="score-ring" :style="{ '--score': (advice?.pickingScore ?? 0) * 3.6 + 'deg' }"><strong>{{ advice?.pickingScore ?? '—' }}</strong><small>分</small></div>
          </article>
          <article class="suitability-item making">
            <div class="suitability-glyph" aria-hidden="true">制</div>
            <div class="suitability-copy"><h3>制茶适宜度</h3><p>{{ advice?.makingText ?? '正在计算' }}</p></div>
            <div class="score-ring" :style="{ '--score': (advice?.makingScore ?? 0) * 3.6 + 'deg' }"><strong>{{ advice?.makingScore ?? '—' }}</strong><small>分</small></div>
          </article>
          <div class="advice-actions">
            <p>建议按当前园区和有效时次生成；更换园区或时次后评分与正文同步更新。</p>
            <button ref="summaryTrigger" type="button" class="primary-button" @click="openSummary">生成作业建议</button>
            <button type="button" class="quiet-button" @click="downloadAdvice">下载建议 TXT</button>
            <button type="button" class="quiet-button" @click="downloadForecast">下载预报 CSV</button>
          </div>
        </div>
      </section>

      <section class="workbench-card forecast-panel" aria-labelledby="forecast-title">
        <div class="card-heading">
          <div><p class="eyebrow">FORECAST DESK</p><h2 id="forecast-title">预报与茶事日历</h2></div>
          <span class="forecast-source">{{ DEMO_PROVENANCE }} · 起报 {{ formatRun(selectedRun) }}</span>
        </div>
        <div class="tabs" role="tablist" aria-label="预报内容">
          <button id="tab-forecast" type="button" role="tab" :aria-selected="activeTab === 'forecast'" aria-controls="panel-forecast" @click="activeTab = 'forecast'">五天预报</button>
          <button id="tab-calendar" type="button" role="tab" :aria-selected="activeTab === 'calendar'" aria-controls="panel-calendar" @click="activeTab = 'calendar'">茶事日历</button>
          <button id="tab-guide" type="button" role="tab" :aria-selected="activeTab === 'guide'" aria-controls="panel-guide" @click="activeTab = 'guide'">灾害指南</button>
        </div>

        <div v-if="activeTab === 'forecast'" id="panel-forecast" role="tabpanel" aria-labelledby="tab-forecast" class="forecast-content">
          <FiveDayTemperatureChart :rows="dailyRows" @chart-state="onChartState" />
          <div class="forecast-day-grid">
            <article v-for="row in dailyRows" :key="row.sourceTime" class="forecast-day-card">
              <div class="forecast-day-top"><strong>{{ row.dateLabel }}</strong><span>{{ row.riskSummary }}</span></div>
              <div class="temperature-range"><span>{{ row.minTemperature }}°</span><i><b :style="{ left: (Math.min(row.minTemperature ?? 0, row.maxTemperature ?? 0) + 2) * 3 + '%', width: Math.max(12, ((row.maxTemperature ?? 0) - (row.minTemperature ?? 0)) * 3) + '%' }"></b></i><strong>{{ row.maxTemperature }}°</strong></div>
              <div class="forecast-day-meta"><span>{{ twelveHourSlots[row.sourceIndex * 2]?.label ?? '天气演示' }}</span><span>风 {{ row.windSpeed }} m/s</span></div>
              <div v-if="selectedRiskItems(row).length" class="risk-chip-row"><span v-for="risk in selectedRiskItems(row)" :key="risk.id">{{ risk.label }} {{ risk.severity }}</span></div>
            </article>
          </div>
          <div class="forecast-table-heading"><strong>逐小时预报</strong><span>24 个固定有效时次 · 当前选择 {{ selectedForecast?.sourceTime ?? '—' }}</span></div>
          <div ref="hourlyTableWrap" class="hourly-table-wrap">
            <VxeTable v-bind="hourlyTableRefBinding" :data="hourlyRows" border stripe height="300" class="workbench-hourly-table">
              <VxeColumn field="sourceTime" title="有效时间" width="170"/>
              <VxeColumn field="weather" title="天气" width="105"/>
              <VxeColumn field="temperature" title="气温 ℃" width="88"/>
              <VxeColumn field="humidity" title="湿度 %" width="88"/>
              <VxeColumn field="rain" title="降水 mm" width="88"/>
              <VxeColumn field="windSpeed" title="风速 m/s" width="100"/>
              <VxeColumn field="windDirectionText" title="风向" width="84"/>
              <VxeColumn field="teaFlightRisk" title="飞防风险" width="95"/>
            </VxeTable>
          </div>
          <p class="table-helper">表格横向滚动可查看所有字段，逐小时值按所选园区坐标独立生成。</p>
        </div>

        <div v-else-if="activeTab === 'calendar'" id="panel-calendar" role="tabpanel" aria-labelledby="tab-calendar" class="calendar-content">
          <div v-if="currentStage" class="current-calendar-stage">
            <span class="calendar-number">第 {{ currentStage.id }} 阶段</span>
            <div><h3>{{ currentStage.TeaGrowingPeriod }}</h3><p>{{ currentStage.TeaAffair }}</p></div>
            <div><span>物候时段</span><strong>{{ currentStage.Period }}</strong></div>
            <div><span>农事提醒</span><strong>{{ currentStage.WeatherCharacteristics }}</strong></div>
          </div>
          <details class="calendar-details">
            <summary>查看完整茶事日历（14 个阶段）</summary>
            <div class="calendar-stage-grid">
              <article v-for="stage in (store.fixedContent.status === 'ready' ? store.fixedContent.value.teaCalendar : [])" :key="stage.id" :class="{ 'is-current': stage.id === currentStage?.id }">
                <span>阶段 {{ stage.id }} · {{ stage.SolarTerms }}</span><strong>{{ stage.TeaGrowingPeriod }}</strong>
                <p>{{ stage.TeaAffair }}</p><small>{{ stage.Period }} · {{ stage.WeatherCharacteristics }}</small>
              </article>
            </div>
          </details>
        </div>

        <div v-else id="panel-guide" role="tabpanel" aria-labelledby="tab-guide" class="guide-content">
          <p class="guide-intro">以下指南复用已归档的本地茶园防灾资料；天气等级来自当前固定演示预报。</p>
          <article v-for="guide in (store.fixedContent.status === 'ready' ? store.fixedContent.value.riskGuides : [])" :key="guide.id" class="guide-row">
            <span class="guide-icon" aria-hidden="true">!</span><div><h3>{{ guide.disaster }}</h3><p>{{ guide.text }}</p></div>
          </article>
        </div>
      </section>

      <footer class="workbench-footer">
        <span>茶园气象工作台 · 本地离线演示</span>
        <RouterLink to="/monitoring">打开采集档案视图</RouterLink>
        <span>不连接外部天气服务 · 不代表业务预报</span>
      </footer>
    </main>

    <dialog ref="summaryDialog" class="advice-dialog" aria-labelledby="dialog-title" @close="restoreSummaryFocus">
      <div class="dialog-top"><div><p class="eyebrow">WORK PLAN SUMMARY</p><h2 id="dialog-title">作业建议摘要</h2></div><button ref="closeSummaryButton" type="button" class="dialog-close" aria-label="关闭作业建议摘要" @click="closeSummary">×</button></div>
      <p class="dialog-provenance">{{ DEMO_PROVENANCE }} · {{ currentGarden?.name.trim() }} · {{ selectedForecast?.sourceTime }}</p>
      <div class="dialog-weather-grid"><div><span>天气</span><strong>{{ selectedForecast?.weather }}</strong></div><div><span>气温</span><strong>{{ selectedForecast?.temperature }} ℃</strong></div><div><span>降水</span><strong>{{ selectedForecast?.rain }} mm</strong></div><div><span>风速</span><strong>{{ selectedForecast?.windSpeed }} m/s</strong></div></div>
      <div class="dialog-advice"><p><b>采摘：</b>{{ advice?.pickingScore }} 分 · {{ advice?.pickingText }}</p><p><b>制茶：</b>{{ advice?.makingScore }} 分 · {{ advice?.makingText }}</p><p><b>风险：</b>{{ advice?.riskDetails }}</p></div>
      <p class="dialog-note">规则评分仅用于离线演示，不构成实际生产调度。</p>
      <div class="dialog-actions"><button type="button" class="quiet-button" @click="closeSummary">关闭</button><button type="button" class="primary-button" @click="triggerSummaryDownload">下载建议 TXT</button></div>
    </dialog>
  </div>
</template>
