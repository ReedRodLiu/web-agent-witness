<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import L from 'leaflet';
import { mapGridSamples, teaIndexSamples, mapPalettes } from '../map-grid-evidence';
import { useWeatherStore } from '../store';
import type { Garden, MapRegion, TeaIndexProduct, WeatherGridProduct } from '../types';

interface FeatureCollection {
  type?: unknown;
  features?: unknown[];
}
type MapLifecycle = 'loading' | 'ready' | 'error';

const emit = defineEmits<{ 'map-state': [state: MapLifecycle]; 'visual-change': []; 'map-motion': [moving: boolean] }>();
const store = useWeatherStore();
const mapElement = ref<HTMLDivElement | null>(null);
const mapState = ref<MapLifecycle>('loading');
const mapError = ref('');
const mapCenter = ref('');
const mapZoom = ref('');
const mapMotion = ref(false);
const registeredMarkerCount = ref(0);

const gridOptions: { id: WeatherGridProduct; label: string }[] = [
  { id: 'rain', label: '累计降水' },
  { id: 'tmax24', label: '高温' },
  { id: 'tmin24', label: '低温' },
  { id: '10uv24', label: '风' },
  { id: 'rh2ma24', label: '湿度' },
];
const indexOptions: { id: TeaIndexProduct; label: string }[] = [
  { id: 'picking', label: '采摘指数' },
  { id: 'making', label: '制茶指数' },
];

let map: L.Map | undefined;
let boundaries: L.GeoJSON | undefined;
let markers: L.LayerGroup | undefined;
const townFeatures = ref<unknown[]>([]);
let lastRegion: MapRegion | undefined;
let mapMotionFrame1: number | undefined;
let mapMotionFrame2: number | undefined;

const selectedGarden = computed(() => store.gardens.find((garden) => garden.id === store.selectedGardenId));
const selectedGridSample = computed(() => mapGridSamples[store.weatherGridProduct]);
const selectedGridTime = computed(() => store.weatherGridTimes[store.weatherGridProduct]);
const selectedIndexSample = computed(() => teaIndexSamples[store.teaIndexProduct]);
const selectedIndexTime = computed(() => store.teaIndexTimes[store.teaIndexProduct]);
const selectedGridPair = computed(() => {
  const sample = selectedGridSample.value;
  const selection = selectedGridTime.value;
  const window = sample.validWindow ?? sample.requestedWindow;
  return toSourceTime(selection.originTime) === sample.originTime
    && window !== null
    && toSourceTime(selection.validTime) === window.start;
});
const selectedIndexPair = computed(() => {
  const sample = selectedIndexSample.value;
  const selection = selectedIndexTime.value;
  const window = sample.validWindow ?? sample.requestedWindow;
  return toSourceTime(selection.originTime) === sample.originTime
    && window !== null
    && toSourceTime(selection.validTime) === window.start;
});
const selectedGridSourceHash = computed(() => selectedGridPair.value ? selectedGridSample.value.sourceSHA256 : '');
const selectedGridOutputHash = computed(() => selectedGridPair.value ? selectedGridSample.value.outputSHA256 : '');
const selectedIndexSourceHash = computed(() => selectedIndexPair.value ? selectedIndexSample.value.sourceSHA256 : '');
const selectedIndexOutputHash = computed(() => selectedIndexPair.value ? selectedIndexSample.value.outputSHA256 : '');
const selectedIndexMetadata = computed(() => store.indexProducts.status === 'ready'
  ? store.indexProducts.value.products.find((product) => product.id === store.teaIndexProduct)
  : undefined);

function toSourceTime(inputTime: string): string {
  return inputTime ? inputTime.replace('T', ' ') + ':00' : '';
}

function inputChangedTime(field: 'originTime' | 'validTime', event: Event) {
  const inputTime = (event.target as HTMLInputElement).value;
  const product = store.weatherGridProduct;
  store.setWeatherGridTime(product, { ...store.weatherGridTimes[product], [field]: inputTime });
}

function inputChangedIndexTime(field: 'originTime' | 'validTime', event: Event) {
  const inputTime = (event.target as HTMLInputElement).value;
  const product = store.teaIndexProduct;
  store.setTeaIndexTime(product, { ...store.teaIndexTimes[product], [field]: inputTime });
}

const gridTimeStatus = computed(() => {
  const sample = selectedGridSample.value;
  const selected = selectedGridTime.value;
  if (toSourceTime(selected.originTime) !== sample.originTime) return '该时次未采集（所选起报时间无样本）';
  if (sample.validWindow) {
    if (toSourceTime(selected.validTime) !== sample.validWindow.start) return '该时次未采集';
    return '截图核对了该 24 小时窗口；格网未解析，不着色';
  }
  if (sample.requestedWindow) {
    if (toSourceTime(selected.validTime) !== sample.requestedWindow.start) return '该时次未采集';
    return '24 小时请求窗口样本已配对；逐小时格网未核实，不着色';
  }
  if (selected.validTime) return '该时次未采集';
  return '已登记原始响应；有效窗口关系未核实，不着色';
});

const indexTimeStatus = computed(() => {
  const sample = selectedIndexSample.value;
  const selected = selectedIndexTime.value;
  if (toSourceTime(selected.originTime) !== sample.originTime) return '该时次未采集（所选起报时间无样本）';
  if (sample.validWindow) {
    if (toSourceTime(selected.validTime) !== sample.validWindow.start) return '该时次未采集';
    return '截图核对了所选指数窗口；24 小时格网未解析';
  }
  if (sample.requestedWindow) {
    if (toSourceTime(selected.validTime) !== sample.requestedWindow.start) return '该时次未采集';
    return '24 小时指数请求窗口样本已配对；格网未解析，不绘制等级';
  }
  if (selected.validTime) return '该时次未采集';
  return '已登记指数响应；有效窗口关系未核实';
});

function compactSampleStatus(status: string, paired: boolean): string {
  if (status.includes('该时次未采集')) return '该时次未采集';
  return paired ? '样本未解析' : '有效时段未核实';
}

const mapRenderSummary = computed(() => {
  if (mapState.value !== 'ready') return '本地地图未就绪；天气格网与茶园指数均未绘制';
  const visibleLayers = [
    store.mapBoundariesVisible ? '本地底图' : '',
    store.smartGardenVisible ? '茶园标记' : '',
  ].filter(Boolean);
  const layerSummary = visibleLayers.length ? `当前仅显示${visibleLayers.join('与')}` : '当前未启用本地图层';
  const weatherSummary = compactSampleStatus(gridTimeStatus.value, selectedGridPair.value);
  const indexSummary = compactSampleStatus(indexTimeStatus.value, selectedIndexPair.value);
  return `${layerSummary}；天气格网：${weatherSummary}；茶园指数：${indexSummary}`;
});

const weatherPaletteKey = computed(() => store.weatherGridProduct === 'tmax24' || store.weatherGridProduct === 'tmin24'
  ? 'airtemp'
  : store.weatherGridProduct === '10uv24'
    ? 'wind'
    : store.weatherGridProduct === 'rh2ma24'
      ? 'rh'
      : 'rain');
const weatherLegend = computed(() => mapPalettes.weatherArrays[weatherPaletteKey.value as keyof typeof mapPalettes.weatherArrays] as readonly {
  min: number;
  max: number | 'NaN';
  color: string;
  equalMin: boolean;
  equalMax: boolean;
}[]);
const weatherUnit = computed(() => selectedGridSample.value.unit);

function legendRange(entry: { min: number; max: number | 'NaN'; equalMax: boolean }): string {
  if (entry.max === 'NaN') return 'x ≥ ' + entry.min;
  return entry.min + ' ≤ x ' + (entry.equalMax ? '≤' : '<') + ' ' + entry.max;
}

const regionLabel = computed(() => store.mapRegion === 'nanping' ? '南平市' : '武夷山市');

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function featuresForRegion(region: MapRegion): unknown[] {
  if (region === 'nanping') return townFeatures.value;
  return townFeatures.value.filter((feature) => {
    const properties = isRecord(feature) && isRecord(feature.properties) ? feature.properties : undefined;
    return properties?.['县'] === '武夷山市';
  });
}

function updateViewAttributes() {
  if (!map) return;
  const center = map.getCenter();
  const nextCenter = JSON.stringify([center.lat, center.lng]);
  const nextZoom = String(map.getZoom());
  const changed = nextCenter !== mapCenter.value || nextZoom !== mapZoom.value;
  mapCenter.value = nextCenter;
  mapZoom.value = nextZoom;
  mapElement.value?.setAttribute('data-map-center', mapCenter.value);
  mapElement.value?.setAttribute('data-map-zoom', mapZoom.value);
  if (changed) emit('visual-change');
}

function cancelMapMotionFrames() {
  if (mapMotionFrame1 !== undefined) cancelAnimationFrame(mapMotionFrame1);
  if (mapMotionFrame2 !== undefined) cancelAnimationFrame(mapMotionFrame2);
  mapMotionFrame1 = undefined;
  mapMotionFrame2 = undefined;
}

function startMapMotion() {
  cancelMapMotionFrames();
  if (mapMotion.value) return;
  mapMotion.value = true;
  mapElement.value?.setAttribute('data-map-motion', 'true');
  emit('map-motion', true);
}

function settleMapMotionAfterPaint() {
  cancelMapMotionFrames();
  mapMotionFrame1 = requestAnimationFrame(() => {
    mapMotionFrame1 = undefined;
    mapMotionFrame2 = requestAnimationFrame(() => {
      mapMotionFrame2 = undefined;
      if (!mapMotion.value) return;
      mapMotion.value = false;
      mapElement.value?.setAttribute('data-map-motion', 'false');
      emit('map-motion', false);
    });
  });
}

function renderBoundaries(region: MapRegion, fitRegion: boolean) {
  if (!map || townFeatures.value.length === 0) return;
  const selectedFeatures = featuresForRegion(region);
  const rootStyles = getComputedStyle(document.documentElement);
  const boundaryColor = rootStyles.getPropertyValue('--seed-glow-cyan').trim();
  const fillColor = rootStyles.getPropertyValue('--seed-status-green-light').trim();
  if (!boundaryColor || !fillColor) throw new Error('map-theme-token-missing');
  boundaries?.remove();
  boundaries = L.geoJSON({
    type: 'FeatureCollection',
    features: selectedFeatures,
  } as never, {
    style: {
      color: boundaryColor,
      weight: region === 'nanping' ? 1 : 1.5,
      opacity: 0.88,
      fillColor,
      fillOpacity: 0.2,
    },
  });
  if (store.mapBoundariesVisible) boundaries.addTo(map);
  mapElement.value?.setAttribute('data-boundaries-visible', String(map.hasLayer(boundaries)));
  mapElement.value?.setAttribute('data-boundary-feature-count', String(store.mapBoundariesVisible ? selectedFeatures.length : 0));
  if (fitRegion) {
    const bounds = boundaries.getBounds();
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [20, 20], maxZoom: 9, animate: false });
  }
  emit('visual-change');
}

function gardenLabel(garden: Garden): string {
  return '茶园 ' + garden.id + ' · ' + garden.name.trim();
}

function renderGardenMarkers() {
  if (!map || !markers) return;
  markers.clearLayers();
  registeredMarkerCount.value = store.gardens.length;
  mapElement.value?.setAttribute('data-marker-count', String(registeredMarkerCount.value));
  mapElement.value?.setAttribute('data-marker-layer-visible', String(store.smartGardenVisible));
  if (!store.smartGardenVisible) {
    emit('visual-change');
    return;
  }
  for (const garden of store.gardens) {
    const label = gardenLabel(garden);
    const marker = L.marker([garden.latitude, garden.longitude], {
      keyboard: false,
      autoPanOnFocus: false,
      title: label,
      alt: label,
      icon: L.divIcon({
        className: garden.id === store.selectedGardenId ? 'garden-marker-icon is-selected' : 'garden-marker-icon',
        html: '<span class="marker-shell" aria-hidden="true"><span class="marker-label">' + garden.id + '</span></span>',
        iconSize: [38, 38],
        iconAnchor: [19, 19],
      }),
      zIndexOffset: garden.id === store.selectedGardenId ? 500 : 0,
    });
    marker.on('click', () => { void store.selectGarden(garden.id); });
    marker.addTo(markers);
    const element = marker.getElement();
    if (element) {
      element.setAttribute('role', 'button');
      element.setAttribute('aria-label', label);
      element.setAttribute('data-garden-id', String(garden.id));
      element.setAttribute('tabindex', '0');
      element.setAttribute('aria-pressed', String(garden.id === store.selectedGardenId));
      const activateByKeyboard = (event: KeyboardEvent) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        event.stopPropagation();
        void store.selectGarden(garden.id);
      };
      element.addEventListener('keydown', activateByKeyboard);
      marker.on('remove', () => element.removeEventListener('keydown', activateByKeyboard));
    }
  }
  emit('visual-change');
}

async function loadLocalGeometry() {
  try {
    const response = await fetch('/map/nanping.town.geojson', { credentials: 'omit' });
    if (!response.ok) throw new Error('local-boundary-http');
    const collection = await response.json() as FeatureCollection;
    if (collection.type !== 'FeatureCollection' || !Array.isArray(collection.features) || collection.features.length !== 142) {
      throw new Error('local-boundary-shape');
    }
    townFeatures.value = collection.features;
    if (featuresForRegion('wuyishan').length !== 10) throw new Error('local-wuyishan-subset');
    renderBoundaries(store.mapRegion, true);
    renderGardenMarkers();
    mapState.value = 'ready';
    mapError.value = '';
    requestAnimationFrame(updateViewAttributes);
    emit('map-state', 'ready');
  } catch {
    mapState.value = 'error';
    mapError.value = '本地乡镇 GeoJSON 未就绪或结构不符；未使用远程底图。';
    emit('map-state', 'error');
  }
}

watch(() => store.mapRegion, (region) => {
  if (mapState.value !== 'ready') return;
  const needsFit = region !== lastRegion;
  renderBoundaries(region, needsFit);
  lastRegion = region;
});
watch(() => store.mapBoundariesVisible, (visible) => {
  if (!map || !boundaries) return;
  if (visible) boundaries.addTo(map);
  else boundaries.remove();
  mapElement.value?.setAttribute('data-boundaries-visible', String(map.hasLayer(boundaries)));
  mapElement.value?.setAttribute('data-boundary-feature-count', String(visible ? featuresForRegion(store.mapRegion).length : 0));
  emit('visual-change');
});
watch(() => store.smartGardenVisible, renderGardenMarkers);
watch(() => store.gardens, renderGardenMarkers, { deep: false });
watch(() => store.selectedGardenId, renderGardenMarkers);

onMounted(() => {
  if (!mapElement.value) {
    mapState.value = 'error';
    mapError.value = '地图容器未就绪。';
    emit('map-state', 'error');
    return;
  }
  map = L.map(mapElement.value, {
    center: [27.9, 118.0],
    zoom: 7,
    zoomControl: true,
    attributionControl: false,
    keyboard: true,
    scrollWheelZoom: true,
    doubleClickZoom: true,
  });
  map.on('moveend zoomend', updateViewAttributes);
  map.on('movestart zoomstart', startMapMotion);
  map.on('moveend zoomend', settleMapMotionAfterPaint);
  L.control.scale({ imperial: false, maxWidth: 100 }).addTo(map);
  markers = L.layerGroup().addTo(map);
  lastRegion = store.mapRegion;
  void loadLocalGeometry();
});

onUnmounted(() => {
  cancelMapMotionFrames();
  if (map) {
    map.off();
    map.remove();
    map = undefined;
  }
  boundaries = undefined;
  markers = undefined;
});
</script>

<template>
  <section
    class="panel local-map-panel"
    aria-labelledby="map-title"
    v-bind="{
      'data-map-region': store.mapRegion,
      'data-weather-product': store.weatherGridProduct,
      'data-index-product': store.teaIndexProduct,
      'data-origin-time': selectedGridTime.originTime,
      'data-valid-time': selectedGridTime.validTime,
      'data-source-hash': selectedGridSourceHash,
      'data-output-hash': selectedGridOutputHash,
      'data-source-body-seq': selectedGridPair ? selectedGridSample.gridBodySeq : '',
      'data-index-origin-time': selectedIndexTime.originTime,
      'data-index-valid-time': selectedIndexTime.validTime,
      'data-index-source-hash': selectedIndexSourceHash,
      'data-index-output-hash': selectedIndexOutputHash,
      'data-index-time-status': indexTimeStatus,
      'data-time-status': gridTimeStatus,
    }"
  >
    <div class="panel-heading map-heading">
      <div>
        <p class="eyebrow">LOCAL GEOGRAPHY</p>
        <h3 id="map-title">茶园监测地图</h3>
      </div>
      <span class="offline-note">本地矢量 · 无远程瓦片</span>
    </div>
    <p class="map-render-note" role="status" aria-live="polite">{{ mapRenderSummary }}</p>

    <div class="map-controls" role="group" aria-label="地图控件">
      <label>
        <span>地图区域</span>
        <select aria-label="地图区域" :value="store.mapRegion" @change="store.setMapRegion(($event.target as HTMLSelectElement).value as MapRegion)">
          <option value="nanping">南平市</option>
          <option value="wuyishan">武夷山市</option>
        </select>
      </label>
      <label>
        <span>天气格网产品</span>
        <select aria-label="天气格网产品" :value="store.weatherGridProduct" @change="store.setWeatherGridProduct(($event.target as HTMLSelectElement).value as WeatherGridProduct)">
          <option v-for="product in gridOptions" :key="product.id" :value="product.id">{{ product.label }}</option>
        </select>
      </label>
      <label>
        <span>茶园指数</span>
        <select aria-label="茶园指数" :value="store.teaIndexProduct" @change="store.setTeaIndexProduct(($event.target as HTMLSelectElement).value as TeaIndexProduct)">
          <option v-for="product in indexOptions" :key="product.id" :value="product.id">{{ product.label }}</option>
        </select>
      </label>
      <label class="map-toggle">
        <input type="checkbox" :checked="store.smartGardenVisible" @change="store.setSmartGardenVisible(($event.target as HTMLInputElement).checked)">
        智慧茶园
      </label>
      <label class="map-toggle">
        <input type="checkbox" :checked="store.mapBoundariesVisible" @change="store.setMapBoundariesVisible(($event.target as HTMLInputElement).checked)">
        本地底图（乡镇边界）
      </label>
    </div>

    <div class="map-blocked-layers" role="group" aria-label="当前不可用图层">
      <button type="button" disabled aria-describedby="radar-block-reason">雷达 · BLOCK</button>
      <span id="radar-block-reason">无可归属离线响应</span>
      <button type="button" disabled aria-describedby="imagery-block-reason">影像 · BLOCK</button>
      <span id="imagery-block-reason">无批准本地影像字节</span>
      <button type="button" disabled aria-describedby="terrain-block-reason">地形 · BLOCK</button>
      <span id="terrain-block-reason">无批准本地地形字节</span>
    </div>

    <div
      ref="mapElement"
      class="local-leaflet-map"
      role="region"
      :aria-label="regionLabel + '本地茶园地图'"
      v-bind="{
        'data-map-ready': mapState === 'ready',
        'data-map-region': store.mapRegion,
        'data-map-center': mapCenter,
        'data-map-zoom': mapZoom,
        'data-map-motion': mapMotion,
        'data-weather-product': store.weatherGridProduct,
        'data-origin-time': selectedGridTime.originTime,
        'data-valid-time': selectedGridTime.validTime,
        'data-source-hash': selectedGridSourceHash,
        'data-output-hash': selectedGridOutputHash,
        'data-source-body-seq': selectedGridPair ? selectedGridSample.gridBodySeq : '',
        'data-index-product': store.teaIndexProduct,
        'data-index-origin-time': selectedIndexTime.originTime,
        'data-index-valid-time': selectedIndexTime.validTime,
        'data-index-source-hash': selectedIndexSourceHash,
        'data-index-output-hash': selectedIndexOutputHash,
        'data-index-time-status': indexTimeStatus,
        'data-marker-count': registeredMarkerCount,
        'data-marker-layer-visible': store.smartGardenVisible,
        'data-boundaries-visible': mapState === 'ready' && store.mapBoundariesVisible,
        'data-boundary-feature-count': mapState === 'ready' && store.mapBoundariesVisible ? (store.mapRegion === 'nanping' ? townFeatures.length : featuresForRegion('wuyishan').length) : 0,
        'data-geometry-features': townFeatures.length,
        'data-grid-render-status': 'unparsed-not-rendered',
        'data-geometry-hash': 'b71a7a10cbfec49cbfa26d044ba931ec64e3ac8fcf34d0b271484de31a6d8117',
      }"
    >
      <span v-if="mapState === 'loading'" class="map-overlay-state">正在载入本地乡镇边界…</span>
      <span v-else-if="mapState === 'error'" class="map-overlay-state map-overlay-error">{{ mapError }}</span>
    </div>

    <div v-if="selectedGarden" class="map-selected-garden" aria-live="polite">
      <strong>当前茶园：{{ selectedGarden.id }} · {{ selectedGarden.name.trim() }}</strong>
      <span>登记坐标 {{ selectedGarden.longitude }}, {{ selectedGarden.latitude }} · 位置选择只切换已登记数据；不会自动平移或缩放地图。</span>
    </div>

    <div class="map-time-controls" role="group" aria-label="地图产品时间控件">
      <fieldset>
        <legend>天气格网时间（各产品独立记忆）</legend>
        <label>
          起报时间
          <input type="datetime-local" step="3600" :value="selectedGridTime.originTime" aria-label="天气格网起报时间" @change="inputChangedTime('originTime', $event)">
        </label>
        <label>
          有效窗口起点
          <input type="datetime-local" step="3600" :value="selectedGridTime.validTime" aria-label="天气格网有效窗口起点" @change="inputChangedTime('validTime', $event)">
        </label>
      </fieldset>
      <fieldset>
        <legend>指数时间（各产品独立记忆）</legend>
        <label>
          起报时间
          <input type="datetime-local" step="3600" :value="selectedIndexTime.originTime" aria-label="茶园指数起报时间" @change="inputChangedIndexTime('originTime', $event)">
        </label>
        <label>
          有效窗口起点
          <input type="datetime-local" step="3600" :value="selectedIndexTime.validTime" aria-label="茶园指数有效窗口起点" @change="inputChangedIndexTime('validTime', $event)">
        </label>
      </fieldset>
    </div>

    <div class="map-status-grid">
      <div class="map-product-status" v-bind="{
        'data-sample-status': gridTimeStatus,
        'data-source-body-seq': selectedGridPair ? selectedGridSample.gridBodySeq : '',
        'data-source-hash': selectedGridSourceHash,
        'data-output-hash': selectedGridOutputHash,
        'data-source-bytes': selectedGridPair ? selectedGridSample.sourceBytes : '',
        'data-catalog-source-hash': selectedGridSample.sourceSHA256,
      }">
        <strong>{{ selectedGridSample.label }} · {{ gridTimeStatus }}</strong>
        <span>所选起报 {{ selectedGridTime.originTime || '未选择' }} · 有效窗口起点 {{ selectedGridTime.validTime || '待选择/待核实' }}</span>
        <details class="map-source-details">
          <summary role="button" aria-label="天气格网样本来源">样本来源</summary>
          <dl>
            <dt>已登记原样本</dt><dd>{{ selectedGridSample.originTime }} · {{ selectedGridSample.sourceBytes.toLocaleString('zh-CN') }} 字节</dd>
            <dt>请求范围</dt><dd>{{ selectedGridSample.requestedWindow ? selectedGridSample.requestedWindow.start + ' — ' + selectedGridSample.requestedWindow.end : '未核实' }}</dd>
            <dt>截图核对</dt><dd>{{ selectedGridSample.timeEvidence?.visibleLabel || (selectedGridSample.validWindow ? selectedGridSample.validWindow.start + ' — ' + selectedGridSample.validWindow.end : '无本产品截图记录') }}</dd>
            <dt>源文件</dt><dd>{{ selectedGridSample.sourceFile }}</dd>
            <dt>源响应</dt><dd>{{ selectedGridSample.sourceRun }} · body {{ selectedGridSample.gridBodySeq }} · {{ selectedGridSample.sourceSHA256 }}</dd>
            <dt>元数据</dt><dd>body {{ selectedGridSample.metadataBodySeq }} · {{ selectedGridSample.metadataBytes }} 字节 · {{ selectedGridSample.metadataSHA256 }}</dd>
            <dt>输出</dt><dd>replica/fixtures/grid-samples/{{ selectedGridSample.outputFile }} · {{ selectedGridSample.outputBytes }} 字节 · {{ selectedGridSample.outputSHA256 }}</dd>
            <dt>转换</dt><dd>{{ selectedGridSample.transformation }}</dd>
          </dl>
        </details>
      </div>
      <div class="map-product-status index-status" v-bind="{
        'data-sample-status': indexTimeStatus,
        'data-source-body-seq': selectedIndexPair ? selectedIndexSample.gridBodySeq : '',
        'data-source-hash': selectedIndexSourceHash,
        'data-output-hash': selectedIndexOutputHash,
        'data-source-bytes': selectedIndexPair ? selectedIndexSample.sourceBytes : '',
        'data-catalog-source-hash': selectedIndexSample.sourceSHA256,
      }">
        <strong>{{ selectedIndexMetadata?.label || selectedIndexSample.label }} · {{ indexTimeStatus }}</strong>
        <span>所选起报 {{ selectedIndexTime.originTime || '未选择' }} · 有效窗口起点 {{ selectedIndexTime.validTime || '待选择/待核实' }}</span>
        <details class="map-source-details">
          <summary role="button" aria-label="茶园指数样本来源">样本来源</summary>
          <dl>
            <dt>已登记原样本</dt><dd>{{ selectedIndexSample.originTime }} · {{ selectedIndexSample.sourceBytes.toLocaleString('zh-CN') }} 字节</dd>
            <dt>24 小时请求范围</dt><dd>{{ selectedIndexSample.requestedWindow ? selectedIndexSample.requestedWindow.start + ' — ' + selectedIndexSample.requestedWindow.end : '未核实' }}</dd>
            <dt>截图核对</dt><dd>{{ selectedIndexSample.timeEvidence?.visibleLabel || (selectedIndexSample.validWindow ? selectedIndexSample.validWindow.start + ' — ' + selectedIndexSample.validWindow.end : '无本产品截图记录') }}</dd>
            <dt>源文件</dt><dd>{{ selectedIndexSample.sourceFile }}</dd>
            <dt>源响应</dt><dd>{{ selectedIndexSample.sourceRun }} · body {{ selectedIndexSample.gridBodySeq }} · {{ selectedIndexSample.sourceSHA256 }}</dd>
            <dt>元数据</dt><dd>body {{ selectedIndexSample.metadataBodySeq }} · {{ selectedIndexSample.metadataBytes }} 字节 · {{ selectedIndexSample.metadataSHA256 }}</dd>
            <dt>输出</dt><dd>replica/fixtures/grid-samples/{{ selectedIndexSample.outputFile }} · {{ selectedIndexSample.outputBytes }} 字节 · {{ selectedIndexSample.outputSHA256 }}</dd>
            <dt>转换</dt><dd>{{ selectedIndexSample.transformation }}</dd>
          </dl>
        </details>
      </div>
    </div>

    <div class="map-legend" role="group" aria-label="地图图例">
      <div class="legend-heading">
        <strong>源端图例规则 · 格网未解码</strong>
        <span>{{ selectedGridSample.label }}（{{ weatherUnit }}）</span>
      </div>
      <details>
        <summary role="button">查看 {{ weatherLegend.length }} 段天气格网色标</summary>
        <ul class="legend-ranges">
          <li v-for="entry in weatherLegend" :key="entry.min + '-' + entry.max">
            <i :style="{ backgroundColor: entry.color }" aria-hidden="true"></i>
            <span>{{ legendRange(entry) }} {{ weatherUnit }}</span>
            <code>{{ entry.color }}</code>
          </li>
        </ul>
        <p class="legend-note">阈值只呈现获准源码中的规则。未解码样本不着色；源端未说明的缺测颜色不补造。</p>
      </details>
      <details>
        <summary role="button">查看指数面色、茶园标记与风险等级（相互独立）</summary>
        <div class="legend-groups">
          <div>
            <strong>指数面色（源端分段）</strong>
            <span v-for="entry in mapPalettes.indexFace" :key="entry.min" class="legend-chip">
              <i :style="{ backgroundColor: entry.color }" aria-hidden="true"></i>
              <span>{{ entry.min }} ≤ x {{ entry.max === null ? '及以上' : '< ' + entry.max }}</span>
              <code>{{ entry.color }}</code>
            </span>
          </div>
          <div>
            <strong>站点适宜度标记（不向本地站点赋级）</strong>
            <span v-for="entry in mapPalettes.indexMarkers" :key="entry.symbol" class="legend-chip">
              <i :style="{ backgroundColor: entry.color }" aria-hidden="true"></i>
              <span>{{ entry.symbol }} · {{ entry.text }}</span>
              <code>{{ entry.color }}</code>
            </span>
          </div>
          <div>
            <strong>天气风险严重度</strong>
            <span v-for="entry in mapPalettes.riskSeverity" :key="entry.label" class="legend-chip">
              <i :style="{ backgroundColor: entry.color }" aria-hidden="true"></i>
              <span>{{ entry.label }}</span>
              <code>{{ entry.color }}</code>
            </span>
          </div>
        </div>
      </details>
    </div>

    <p v-if="mapState === 'error'" class="map-error-state" role="status">{{ mapError }}</p>
  </section>
</template>
