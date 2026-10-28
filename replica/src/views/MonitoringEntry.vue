<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import ObservationPanel from '../components/ObservationPanel.vue';
import FiveDayTemperatureChart from '../components/FiveDayTemperatureChart.vue';
import PanelState from '../components/PanelState.vue';
import LocalMapPanel from '../components/LocalMapPanel.vue';
import { VxeColumn, VxeTable } from 'vxe-table';
import { buildFiveDayRows, buildHourlyRows, buildTwelveHourWeatherSlots, sourceTimeKey } from '../forecast-view-model';
import { useWeatherStore } from '../store';
import type { GardenId } from '../types';

const store = useWeatherStore();
const mapLifecycle = ref<'loading' | 'ready' | 'error'>('loading');
const appSettled = computed(() => mapLifecycle.value !== 'loading'
  && store.gardenRegistry.status !== 'notcaptured'
  && store.fixedContent.status !== 'notcaptured'
  && store.indexProducts.status !== 'notcaptured'
  && ![store.observation, store.hourly, store.daily, store.twelveHour, store.fixedContent, store.indexProducts]
    .some((result) => result.status === 'loading'));
const now = ref(new Date());
const hourlyTableViewport = ref<HTMLElement | null>(null);
const hourlyTimeInput = ref('');
let clockTimer: ReturnType<typeof setInterval> | undefined;

const dateFormatter = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' });
const timeFormatter = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
const displayDate = computed(() => dateFormatter.format(now.value));
const displayTime = computed(() => timeFormatter.format(now.value));
const currentGarden = computed(() => store.gardens.find((garden) => garden.id === store.selectedGardenId));
const currentIntroduction = computed(() => {
  const content = store.fixedContent;
  return content.status === 'ready' ? content.value.introductions.find((item) => item.id === store.selectedGardenId) : undefined;
});
const selectedStage = computed(() => {
  const content = store.fixedContent;
  return content.status === 'ready' ? content.value.teaCalendar.find((item) => item.id === content.value.activeTeaStageId) : undefined;
});
const fiveDayRows = computed(() => store.daily.status === 'ready'
  ? buildFiveDayRows(store.daily.value)
  : { status: 'notcaptured' as const });
const twelveHourWeatherSlots = computed(() => store.daily.status === 'ready' && store.twelveHour.status === 'ready'
  ? buildTwelveHourWeatherSlots(store.daily.value, store.twelveHour.value)
  : { status: 'notcaptured' as const });
const hourlyRows = computed(() => store.hourly.status === 'ready'
  ? buildHourlyRows(store.hourly.value)
  : { status: 'notcaptured' as const });
const hourlyTableRows = computed(() => hourlyRows.value.status === 'ready' ? [...hourlyRows.value.value] : []);
const hourlyDatasetKey = computed(() => store.hourly.status === 'ready'
  ? sourceTimeKey(store.hourly.value)
  : '');

const chartLifecycle = ref<'loading' | 'ready' | 'error'>('loading');
const chartRequired = computed(() => fiveDayRows.value.status === 'ready');
const visualReady = ref(false);
const mapMotion = ref(false);
const mapViewRevision = ref(0);
const visualStateKey = computed(() => JSON.stringify({
  selectedGardenId: store.selectedGardenId, mapRegion: store.mapRegion,
  mapBoundariesVisible: store.mapBoundariesVisible, smartGardenVisible: store.smartGardenVisible,
  weatherGridProduct: store.weatherGridProduct, weatherGridTimes: store.weatherGridTimes,
  teaIndexProduct: store.teaIndexProduct, teaIndexTimes: store.teaIndexTimes,
  hourlyTimeInput: hourlyTimeInput.value, hourlyRequestedPredictionTime: store.hourlyRequestedPredictionTime,
  hourlyDatasetKey: hourlyDatasetKey.value,
  panelStates: [store.gardenRegistry.status, store.fixedContent.status, store.indexProducts.status,
    store.observation.status, store.hourly.status, store.daily.status, store.twelveHour.status],
  mapLifecycle: mapLifecycle.value, chartLifecycle: chartLifecycle.value, mapViewRevision: mapViewRevision.value,
}));
let visualGeneration = 0;
let firstPaintFrame: number | undefined;
let settledPaintFrame: number | undefined;

function cancelVisualFrames() {
  if (firstPaintFrame !== undefined) cancelAnimationFrame(firstPaintFrame);
  if (settledPaintFrame !== undefined) cancelAnimationFrame(settledPaintFrame);
  firstPaintFrame = undefined;
  settledPaintFrame = undefined;
}

function canMarkVisualReady() {
  return appSettled.value && mapLifecycle.value !== 'loading'
    && !mapMotion.value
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

function onMapVisualChange() {
  mapViewRevision.value += 1;
}

function onMapMotion(moving: boolean) {
  mapMotion.value = moving;
  resetVisualReadiness();
}

function sourceTimeToInput(sourceTime: string): string {
  const match = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}):\d{2}$/.exec(sourceTime);
  return match ? `${match[1]}T${match[2]}` : '';
}

function inputToSourceTime(input: string): string | undefined {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(input);
  return match ? `${match[1]} ${match[2]}:${match[3]}:00` : undefined;
}

const hourlyStateLabel = computed(() => store.hourly.status === 'notcaptured'
  && store.hourlyRequestedPredictionTime !== null
  ? '该时次未采集'
  : undefined);

watch(visualStateKey, resetVisualReadiness, { flush: 'post' });
watch(() => store.selectedGardenId, () => { hourlyTimeInput.value = ''; }, { flush: 'sync' });
watch(() => store.hourly.status === 'ready' ? store.hourly.value.attributes.predictionTime : undefined, (predictionTime) => {
  if (predictionTime && store.hourlyRequestedPredictionTime === null) hourlyTimeInput.value = sourceTimeToInput(predictionTime);
}, { immediate: true, flush: 'post' });
let lastReadyHourlyDatasetKey = '';

watch(hourlyDatasetKey, (next) => {
  if (!next) return;
  if (lastReadyHourlyDatasetKey && next !== lastReadyHourlyDatasetKey) {
    hourlyTableViewport.value?.querySelector<HTMLElement>('.vxe-table--body-inner-wrapper')?.scrollTo({ left: 0, top: 0 });
  }
  lastReadyHourlyDatasetKey = next;
}, { flush: 'post' });

function selectGarden(event: Event) {
  const selected = Number((event.target as HTMLSelectElement).value);
  const garden = store.gardens.find((item) => item.id === selected);
  if (garden) void store.selectGarden(garden.id as GardenId);
}

function applyHourlyTime() {
  const predictionTime = inputToSourceTime(hourlyTimeInput.value);
  if (predictionTime) void store.requestHourlyPredictionTime(predictionTime);
}

function displayValue(value: string | number | null): string {
  return value === null ? '—' : String(value);
}

function valueTitle(value: string | number | null, field: string): string {
  return value === null ? `源字段 ${field} 的值为 null` : `源字段 ${field}`;
}

function weatherSlotsForDay(dayIndex: number) {
  if (twelveHourWeatherSlots.value.status !== 'ready') return [];
  return twelveHourWeatherSlots.value.value.slice(dayIndex * 2, dayIndex * 2 + 2);
}

onMounted(() => {
  document.title = '采集档案 · 南平茶园气象';
  void store.switchDataMode('source');
  clockTimer = setInterval(() => { now.value = new Date(); }, 1_000);
});

onUnmounted(() => {
  if (clockTimer !== undefined) clearInterval(clockTimer);
  cancelVisualFrames();
});
</script>

<template>
  <div
    class="app-frame"
    v-bind="{
      'data-settled': appSettled ? 'true' : 'false',
      'data-visual-ready': visualReady ? 'true' : 'false',
      'data-map-motion': mapMotion ? 'true' : 'false',
      'data-visual-state': !appSettled ? 'loading' : visualReady ? (mapLifecycle === 'ready' ? 'settled-with-render-blocks' : 'settled-with-map-error') : 'settled-awaiting-paint',
      'data-render-blocks': 'radar imagery terrain weather-grid-decoder tea-index-decoder',
    }"
  >
    <header class="app-header">
      <div class="brand-block">
        <h1>南平·茶叶气象</h1>
        <span class="brand-caption">茶园监测与预报</span>
      </div>
      <nav aria-label="当前模块">
        <RouterLink to="/monitoring" aria-current="page">监测预报</RouterLink>
      </nav>
      <div class="header-tools">
        <div class="pag-fallback" role="img" aria-label="装饰动画使用 CSS 扫光静态降级">
          <span class="pag-sweep"></span>
          <span>CSS 扫光 · 静态降级</span>
        </div>
        <div class="header-clock" role="group" aria-label="本地独立时钟">
          <time class="clock-date">{{ displayDate }}</time>
          <time class="clock-time">{{ displayTime }}</time>
        </div>
      </div>
    </header>

    <main id="main-content" class="dashboard">
      <div class="page-toolbar">
        <div>
          <p class="eyebrow">NANPING TEA WEATHER</p>
          <h2 id="page-title">监测预报</h2>
        </div>
        <div class="garden-control">
          <label for="garden-select">当前茶园</label>
          <select id="garden-select" aria-label="选择茶园" :value="store.selectedGardenId" :disabled="store.gardenRegistry.status !== 'ready'" @change="selectGarden">
          <option v-for="garden in store.gardens" :key="garden.id" :value="garden.id">{{ garden.id }} · {{ garden.name.trim() }}</option>
          </select>
          <PanelState v-if="store.gardenRegistry.status !== 'ready'" :result="store.gardenRegistry" />
        </div>
      </div>

      <div class="dashboard-columns">
        <aside class="dashboard-column left-dashboard-column" aria-label="茶园情况与实况">
        <section class="panel intro-panel" aria-labelledby="garden-title">
          <div class="panel-heading">
            <div>
              <p class="eyebrow">TEA GARDEN</p>
              <h3 id="garden-title">{{ currentGarden ? `${currentGarden.id} · ${currentIntroduction?.stationname.trim() || currentGarden.name.trim()}` : '茶园简介' }}</h3>
            </div>
            <div class="photo-placeholder" role="img" aria-label="PHOTO_UNAVAILABLE：茶园照片来源不可用">
              <strong>PHOTO_UNAVAILABLE</strong>
              <span>照片来源不可用</span>
            </div>
          </div>
          <PanelState v-if="store.fixedContent.status !== 'ready'" :result="store.fixedContent" />
          <details v-else-if="currentIntroduction" class="content-details intro-details">
            <summary role="button">查看完整茶园简介</summary>
            <p class="garden-introduction">{{ currentIntroduction.text }}</p>
          </details>
          <PanelState v-else :result="{ status: 'notcaptured' }" />
          <div v-if="currentGarden" class="garden-coordinates">
            <span>登记坐标</span>
            <strong>{{ currentGarden.longitude }}, {{ currentGarden.latitude }}</strong>
          </div>
        </section>

        <section class="panel observation-panel" aria-labelledby="observation-title">
          <div class="panel-heading">
            <div>
              <p class="eyebrow">OBSERVATION</p>
              <h3 id="observation-title">实况监测</h3>
            </div>
            <span class="live-mark"><i></i> 样本</span>
          </div>
          <ObservationPanel :result="store.observation" />
        </section>

        <section class="panel calendar-panel" aria-labelledby="calendar-title">
          <div class="panel-heading">
            <div>
              <p class="eyebrow">TEA CALENDAR</p>
              <h3 id="calendar-title">当前茶事</h3>
            </div>
            <span v-if="selectedStage" class="active-stage">固定样本阶段 · {{ selectedStage.TeaGrowingPeriod }}</span>
          </div>
          <PanelState v-if="store.fixedContent.status !== 'ready'" :result="store.fixedContent" />
          <div v-else class="calendar-current">
            <article v-if="selectedStage" class="current-stage-card" v-bind="{ 'data-stage-id': selectedStage.id }">
              <div class="stage-title"><strong>{{ selectedStage.TeaGrowingPeriod }}</strong><span>{{ selectedStage.Period }}</span></div>
              <p><b>农事</b>{{ selectedStage.TeaAffair }}</p>
              <p><b>天气</b>{{ selectedStage.WeatherCharacteristics }}</p>
              <p><b>节气</b>{{ selectedStage.SolarTerms }}</p>
              <small>{{ selectedStage.BeginTime }} — {{ selectedStage.EndTime }}</small>
            </article>
            <details class="content-details">
              <summary role="button">查看完整14阶段茶事日历</summary>
              <div class="calendar-list">
                <article v-for="stage in store.fixedContent.value.teaCalendar" :key="stage.id" class="calendar-stage" :class="{ 'is-selected-stage': stage.id === store.fixedContent.value.activeTeaStageId }" :aria-label="stage.TeaGrowingPeriod" v-bind="{ 'data-stage-id': stage.id }">
                  <div class="stage-title"><strong>{{ stage.TeaGrowingPeriod }}</strong><span>{{ stage.Period }}</span></div>
                  <p><b>农事</b>{{ stage.TeaAffair }}</p>
                  <p><b>天气</b>{{ stage.WeatherCharacteristics }}</p>
                  <p><b>节气</b>{{ stage.SolarTerms }}</p>
                  <small>{{ stage.BeginTime }} — {{ stage.EndTime }}</small>
                </article>
              </div>
            </details>
          </div>
        </section>

        </aside>
        <section class="dashboard-column center-dashboard-column" aria-label="地图与图层">
          <LocalMapPanel @map-state="mapLifecycle = $event" @visual-change="onMapVisualChange" @map-motion="onMapMotion" />
        <section class="panel index-panel" aria-labelledby="index-title">
          <div class="panel-heading">
            <div>
              <p class="eyebrow">TEA SERVICE INDEX</p>
              <h3 id="index-title">采摘 / 制茶指数</h3>
            </div>
          </div>
          <PanelState v-if="store.indexProducts.status !== 'ready'" :result="store.indexProducts" />
          <div v-else class="index-products">
            <article v-for="product in store.indexProducts.value.products" :key="product.id" class="index-product" :aria-label="product.label">
              <span>{{ product.label }}</span>
              <strong>样本已采集 · 格网未解析</strong>
              <small>{{ product.predictionTime }} · 有效 {{ product.validHours }}h</small>
              <p>当前不显示指数等级</p>
            </article>
          </div>
        </section>
      <section class="panel guide-panel" aria-labelledby="guide-title">
        <div class="panel-heading">
          <div>
            <p class="eyebrow">RISK GUIDE</p>
            <h3 id="guide-title">灾害风险防范指南</h3>
          </div>
        </div>
        <PanelState v-if="store.fixedContent.status !== 'ready'" :result="store.fixedContent" />
        <details v-else class="content-details">
          <summary role="button">查看全部 {{ store.fixedContent.value.riskGuides.length }} 项防范指南</summary>
          <div class="guide-list">
            <article v-for="guide in store.fixedContent.value.riskGuides" :key="guide.id" class="guide-item">
              <h4>{{ guide.disaster }}</h4>
              <p>{{ guide.text }}</p>
            </article>
          </div>
        </details>
      </section>

        </section>
        <aside class="dashboard-column right-dashboard-column" aria-label="预报数据">
      <section class="panel five-day-panel" aria-labelledby="five-day-title">
        <div class="panel-heading">
          <div>
            <p class="eyebrow">FIVE-DAY FORECAST</p>
            <h3 id="five-day-title">五天预报与天气风险</h3>
          </div>
          <span v-if="store.daily.status === 'ready'" class="source-time">起报时间 {{ store.daily.value.attributes.predictionTime }} · 有效时间范围 {{ store.daily.value.attributes.beginTime }} — {{ store.daily.value.attributes.endTime }} · 时间间隔 {{ store.daily.value.attributes.timeInterval }}h</span>
        </div>
        <PanelState v-if="store.daily.status !== 'ready'" :result="store.daily" />
        <div class="weather-source-state">
          <strong>12 小时天气描述</strong>
          <PanelState v-if="store.twelveHour.status !== 'ready'" :result="store.twelveHour" />
          <PanelState v-else-if="store.daily.status === 'ready' && twelveHourWeatherSlots.status !== 'ready'" :result="twelveHourWeatherSlots" />
        </div>
        <PanelState v-if="store.daily.status === 'ready' && fiveDayRows.status !== 'ready'" :result="fiveDayRows" />
        <FiveDayTemperatureChart v-if="fiveDayRows.status === 'ready'" :rows="fiveDayRows.value" @chart-state="chartLifecycle = $event" />
        <div v-if="fiveDayRows.status === 'ready'" class="five-day-grid">
            <article v-for="day in fiveDayRows.value" :key="day.sourceTime" class="forecast-day" :aria-label="day.dateLabel" v-bind="{ 'data-source-index': day.sourceIndex, 'data-source-time': day.sourceTime }">
            <header class="forecast-day-header">
              <strong>{{ day.dateLabel }}</strong>
              <span>{{ day.riskSummary }}</span>
            </header>
            <div class="day-weather-slots">
              <span v-if="twelveHourWeatherSlots.status !== 'ready'" class="weather-not-available">12 小时天气描述未就绪</span>
              <span v-for="slot in weatherSlotsForDay(day.sourceIndex)" :key="slot.sourceTime" v-bind="{ 'data-source-index': slot.sourceIndex, 'data-source-time': slot.sourceTime }">{{ slot.label }}</span>
            </div>
            <div class="day-values">
              <span>最低 / 最高</span><strong>{{ displayValue(day.minTemperature) }} / {{ displayValue(day.maxTemperature) }} ℃</strong>
              <span>风速 / 风力</span><strong>{{ displayValue(day.windSpeed) }} m/s / {{ displayValue(day.windPower) }}</strong>
              <span>风向</span><strong>{{ displayValue(day.windDirection) }} / {{ displayValue(day.windDirectionDegrees) }}</strong>
            </div>
            <div class="risk-items" role="group" aria-label="分项风险值">
              <span v-for="risk in day.risks" :key="risk.id" class="risk-chip" v-bind="{ 'data-risk': risk.id, 'data-risk-value': risk.value === null ? 'null' : risk.value }">
                {{ risk.label }} {{ displayValue(risk.value) }} · {{ risk.severity }}
              </span>
            </div>
          </article>
        </div>
      </section>

      <section class="panel hourly-panel" aria-labelledby="hourly-title">
        <div class="panel-heading">
          <div>
            <p class="eyebrow">HOURLY FORECAST</p>
            <h3 id="hourly-title">逐小时预报</h3>
          </div>
          <span v-if="store.hourly.status === 'ready'" class="source-time">起报时间 {{ store.hourly.value.attributes.predictionTime }} · 有效时间范围 {{ store.hourly.value.attributes.beginTime }} — {{ store.hourly.value.attributes.endTime }} · 时间间隔 {{ store.hourly.value.attributes.timeInterval }}h</span>
        </div>
        <div class="hourly-controls">
          <label for="hourly-prediction-time">逐小时起报时间</label>
          <input id="hourly-prediction-time" v-model="hourlyTimeInput" type="datetime-local" step="3600">
          <button type="button" @click="applyHourlyTime">应用时次</button>
        </div>
        <PanelState v-if="store.hourly.status !== 'ready'" :result="store.hourly" :label="hourlyStateLabel" />
        <PanelState v-else-if="hourlyRows.status !== 'ready'" :result="hourlyRows" />
        <div v-else ref="hourlyTableViewport" class="hourly-scroll" role="region" aria-label="逐小时预报表，可横向和纵向滚动">
          <VxeTable
            class="hourly-table"
            :data="hourlyTableRows"
            :height="420"
            :border="true"
            :stripe="true"
            :show-overflow="false"
            :row-config="{ keyField: 'sourceTime' }"
            :column-config="{ resizable: false }"
            v-bind="{ 'data-dataset-key': hourlyDatasetKey }"
          >
            <VxeColumn field="sourceTime" title="预报时次" width="180" fixed="left">
              <template #default="{ row }"><span :title="`源数组序号 ${row.sourceIndex}`">{{ row.sourceTime }}</span></template>
            </VxeColumn>
            <VxeColumn field="weather" title="天气现象" width="150" />
            <VxeColumn field="temperature" title="气温（℃）" width="110">
              <template #default="{ row }"><span :title="valueTitle(row.temperature, 't2m_value')">{{ displayValue(row.temperature) }}</span></template>
            </VxeColumn>
            <VxeColumn field="humidity" title="相对湿度（%）" width="120">
              <template #default="{ row }"><span :title="valueTitle(row.humidity, 'rh2m_value')">{{ displayValue(row.humidity) }}</span></template>
            </VxeColumn>
            <VxeColumn field="visibility" title="能见度" width="105">
              <template #default="{ row }"><span :title="valueTitle(row.visibility, 'vis_value')">{{ displayValue(row.visibility) }}</span></template>
            </VxeColumn>
            <VxeColumn field="windSpeed" title="风速（m/s）" width="115">
              <template #default="{ row }"><span :title="valueTitle(row.windSpeed, '10uv_speed_value')">{{ displayValue(row.windSpeed) }}</span></template>
            </VxeColumn>
            <VxeColumn field="windDirection" title="风向" width="150">
              <template #default="{ row }"><span :title="`源字段 10uv_dir_value${row.windDirection === null ? ' 的值为 null' : ''}；描述字段 10uv_dir_desc_value`">{{ displayValue(row.windDirection) }} · {{ row.windDirectionText || '—' }}</span></template>
            </VxeColumn>
            <VxeColumn field="windPower" title="风力" width="95">
              <template #default="{ row }"><span :title="valueTitle(row.windPower, '10uv_power_value')">{{ displayValue(row.windPower) }}</span></template>
            </VxeColumn>
            <VxeColumn field="rain" title="1小时降水（mm）" width="135">
              <template #default="{ row }"><span :title="valueTitle(row.rain, 'rain_value')">{{ displayValue(row.rain) }}</span></template>
            </VxeColumn>
            <VxeColumn field="teaFlightRisk" title="飞防风险" width="110">
              <template #default="{ row }">
                <span
                  v-bind="{ 'data-source-field': 'tea_flight_value', 'data-source-value': row.teaFlight === null ? 'null' : String(row.teaFlight), 'data-source-null': row.teaFlight === null ? 'true' : undefined }"
                  :title="`${valueTitle(row.teaFlight, 'tea_flight_value')}；风险等级 ${row.teaFlightRisk}`"
                >{{ row.teaFlightRisk }}</span>
              </template>
            </VxeColumn>
          </VxeTable>
        </div>
        <p class="table-note">逐小时样本按预报时次顺序展示，空值显示为“—”。</p>
      </section>        </aside>
      </div>
      <footer class="archive-footer">
        <RouterLink to="/workbench">返回茶园气象工作台</RouterLink>
      </footer>
    </main>
  </div>
</template>
