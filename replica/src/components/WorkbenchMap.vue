<script setup lang="ts">
import { nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import L from 'leaflet';
import { createDemoFieldSampler, demoFieldColor } from '../demo-model';
import { useWeatherStore } from '../store';
import type { Garden } from '../types';
import type { DemoMapProduct } from '../demo-model';

const props = defineProps<{ basemap: 'terrain' | 'light' | 'dark' }>();
const emit = defineEmits<{
  'visual-ready': [ready: boolean];
  'map-state': [state: 'loading' | 'ready' | 'error'];
  'map-motion': [moving: boolean];
}>();
const store = useWeatherStore();
const mapElement = ref<HTMLDivElement | null>(null);
const mapState = ref<'loading' | 'ready' | 'error'>('loading');
const visualReady = ref(false);
const mapError = ref('');
let map: L.Map | undefined;
let boundaries: L.GeoJSON | undefined;
let markers: L.LayerGroup | undefined;
let fieldCanvas: HTMLCanvasElement | undefined;
let features: unknown[] = [];
let resizeObserver: ResizeObserver | undefined;
let readyFrame1: number | undefined;
let readyFrame2: number | undefined;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function regionFeatures(): unknown[] {
  if (store.mapRegion === 'nanping') return features;
  return features.filter((feature) => {
    const properties = isRecord(feature) && isRecord(feature.properties) ? feature.properties : undefined;
    return properties?.['县'] === '武夷山市';
  });
}

function cancelReadyFrames() {
  if (readyFrame1 !== undefined) cancelAnimationFrame(readyFrame1);
  if (readyFrame2 !== undefined) cancelAnimationFrame(readyFrame2);
  readyFrame1 = undefined;
  readyFrame2 = undefined;
}

function settleVisualAfterPaint() {
  cancelReadyFrames();
  visualReady.value = false;
  emit('visual-ready', false);
  readyFrame1 = requestAnimationFrame(() => {
    readyFrame1 = undefined;
    readyFrame2 = requestAnimationFrame(() => {
      readyFrame2 = undefined;
      const ready = mapState.value !== 'loading';
      visualReady.value = ready;
      emit('visual-ready', ready);
    });
  });
}

function colorFor(product: DemoMapProduct, value: number): string {
  return demoFieldColor(product, value);
}

function selectedTime() {
  return store.demoMapTimes[store.demoMapProduct];
}

function appendRing(context: CanvasRenderingContext2D, ring: unknown) {
  if (!Array.isArray(ring) || ring.length < 3 || !map) return;
  let started = false;
  for (const coordinate of ring) {
    if (!Array.isArray(coordinate) || typeof coordinate[0] !== 'number' || typeof coordinate[1] !== 'number') continue;
    const point = map.latLngToContainerPoint([coordinate[1], coordinate[0]]);
    if (!started) {
      context.moveTo(point.x, point.y);
      started = true;
    } else {
      context.lineTo(point.x, point.y);
    }
  }
  if (started) context.closePath();
}

function appendPolygon(context: CanvasRenderingContext2D, coordinates: unknown) {
  if (!Array.isArray(coordinates)) return;
  for (const ring of coordinates) appendRing(context, ring);
}

function clipToActiveRegion(context: CanvasRenderingContext2D) {
  context.beginPath();
  for (const feature of regionFeatures()) {
    if (!isRecord(feature) || !isRecord(feature.geometry)) continue;
    const geometry = feature.geometry;
    if (geometry.type === 'Polygon') appendPolygon(context, geometry.coordinates);
    if (geometry.type === 'MultiPolygon' && Array.isArray(geometry.coordinates)) {
      for (const polygon of geometry.coordinates) appendPolygon(context, polygon);
    }
  }
  context.clip('evenodd');
}

function drawField() {
  if (!map || !fieldCanvas || store.gardens.length === 0) return;
  const size = map.getSize();
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  fieldCanvas.width = Math.max(1, Math.round(size.x * ratio));
  fieldCanvas.height = Math.max(1, Math.round(size.y * ratio));
  fieldCanvas.style.width = size.x + 'px';
  fieldCanvas.style.height = size.y + 'px';
  L.DomUtil.setPosition(fieldCanvas, map.containerPointToLayerPoint([0, 0]));
  const context = fieldCanvas.getContext('2d');
  if (!context) return;
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, size.x, size.y);
  const selection = selectedTime();
  const sampler = createDemoFieldSampler(store.demoMapProduct, selection.originTime, selection.validHour, store.gardens);
  const columns = Math.max(120, Math.min(260, Math.ceil(size.x / 4.5)));
  const rows = Math.max(80, Math.min(180, Math.ceil(size.y / 4)));
  const heatmap = document.createElement('canvas');
  heatmap.width = columns;
  heatmap.height = rows;
  const heatContext = heatmap.getContext('2d');
  if (!heatContext) return;
  const pixels = heatContext.createImageData(columns, rows);
  const rain = store.demoMapProduct === 'rain';
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const x = ((column + 0.5) / columns) * size.x;
      const y = ((row + 0.5) / rows) * size.y;
      const point = map.containerPointToLatLng([x, y]);
      const value = sampler(point.lng, point.lat).value;
      if (rain && value < 0.12) continue;
      const color = colorFor(store.demoMapProduct, value);
      const offset = (row * columns + column) * 4;
      pixels.data[offset] = Number.parseInt(color.slice(1, 3), 16);
      pixels.data[offset + 1] = Number.parseInt(color.slice(3, 5), 16);
      pixels.data[offset + 2] = Number.parseInt(color.slice(5, 7), 16);
      pixels.data[offset + 3] = Math.round((rain ? Math.min(0.75, 0.34 + value * 0.2) : 0.55) * 255);
    }
  }
  heatContext.putImageData(pixels, 0, 0);
  context.save();
  clipToActiveRegion(context);
  context.imageSmoothingEnabled = true;
  context.filter = `blur(${Math.max(4, Math.min(7, size.x / 200))}px)`;
  context.drawImage(heatmap, 0, 0, size.x, size.y);
  context.restore();
  mapElement.value?.setAttribute('data-field-product', store.demoMapProduct);
  mapElement.value?.setAttribute('data-field-origin', selection.originTime);
  mapElement.value?.setAttribute('data-field-hour', String(selection.validHour));
  const center = map.getCenter();
  mapElement.value?.setAttribute('data-map-center', `${center.lat.toFixed(6)},${center.lng.toFixed(6)}`);
  mapElement.value?.setAttribute('data-map-zoom', String(map.getZoom()));
}

function renderBoundaries(fitRegion = false) {
  if (!map || features.length === 0) return;
  boundaries?.remove();
  boundaries = L.geoJSON({ type: 'FeatureCollection', features: regionFeatures() } as never, {
    style: {
      color: props.basemap === 'dark' ? '#b8d7b7' : '#3f715c',
      weight: 1.35,
      opacity: 0.92,
      fillColor: props.basemap === 'dark' ? '#52705f' : '#9fb99a',
      fillOpacity: props.basemap === 'dark' ? 0.1 : 0.12,
    },
  });
  if (store.mapBoundariesVisible) boundaries.addTo(map);
  if (fitRegion) {
    const bounds = boundaries.getBounds();
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [24, 24], maxZoom: 10, animate: false });
  }
}

function gardenLabel(garden: Garden): string {
  return '茶园 ' + garden.id + ' · ' + garden.name.trim();
}

function renderMarkers() {
  if (!map || !markers) return;
  markers.clearLayers();
  if (!store.smartGardenVisible) return;
  const selection = selectedTime();
  for (const garden of store.gardens) {
    const selected = garden.id === store.selectedGardenId;
    const label = gardenLabel(garden);
    const marker = L.marker([garden.latitude, garden.longitude], {
      title: label,
      alt: label,
      icon: L.divIcon({
        className: selected ? 'workbench-marker is-selected' : 'workbench-marker',
        html: '<span class="workbench-marker__core"><span>' + garden.id + '</span></span>',
        iconSize: [38, 38],
        iconAnchor: [19, 19],
      }),
    });
    marker.on('click', () => { void store.selectGarden(garden.id); });
    marker.setZIndexOffset(selected ? 1200 : 0).addTo(markers);
    const element = marker.getElement();
    if (element) {
      element.setAttribute('role', 'button');
      element.setAttribute('aria-label', label);
      element.setAttribute('data-garden-id', String(garden.id));
      element.setAttribute('data-garden-latitude', String(garden.latitude));
      element.setAttribute('data-garden-longitude', String(garden.longitude));
      element.setAttribute('tabindex', '0');
      element.setAttribute('aria-pressed', String(selected));
      element.addEventListener('keydown', (event: KeyboardEvent) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        event.stopPropagation();
        void store.selectGarden(garden.id);
      });
    }
  }
}

async function loadLocalMap() {
  try {
    const response = await fetch('/map/nanping.town.geojson', { credentials: 'omit' });
    if (!response.ok) throw new Error('本地行政边界读取失败');
    const collection = await response.json() as { features?: unknown };
    if (!Array.isArray(collection.features) || collection.features.length !== 142) throw new Error('本地行政边界结构不完整');
    features = collection.features;
    if (!map || !markers) return;
    map.getContainer().classList.add('demo-map__leaflet');
    map.removeLayer(markers);
    const layerPane = map.getPanes().tilePane;
    fieldCanvas = document.createElement('canvas');
    fieldCanvas.className = 'demo-field-canvas';
    fieldCanvas.style.position = 'absolute';
    fieldCanvas.style.zIndex = '250';
    fieldCanvas.style.pointerEvents = 'none';
    layerPane.append(fieldCanvas);
    markers.addTo(map);
    renderBoundaries(true);
    renderMarkers();
    drawField();
    mapState.value = 'ready';
    mapElement.value?.setAttribute('data-map-state', 'ready');
    emit('map-state', 'ready');
    settleVisualAfterPaint();
  } catch (error) {
    mapState.value = 'error';
    mapError.value = error instanceof Error ? error.message : '本地地图无法载入';
    mapElement.value?.setAttribute('data-map-state', 'error');
    emit('map-state', 'error');
    settleVisualAfterPaint();
  }
}

function fitRegion() {
  renderBoundaries(true);
  drawField();
  settleVisualAfterPaint();
}

function locateGarden() {
  const garden = store.gardens.find((item) => item.id === store.selectedGardenId);
  if (!map || !garden) return;
  map.setView([garden.latitude, garden.longitude], Math.max(map.getZoom(), 10), { animate: false });
  settleVisualAfterPaint();
}

function resetView() {
  if (!map) return;
  renderBoundaries(true);
  settleVisualAfterPaint();
}

defineExpose({ locateGarden, resetView });

watch(() => store.mapRegion, () => { fitRegion(); });
watch(() => store.mapBoundariesVisible, () => {
  if (!map || !boundaries) return;
  if (store.mapBoundariesVisible) boundaries.addTo(map);
  else boundaries.remove();
  settleVisualAfterPaint();
});
watch(() => store.smartGardenVisible, renderMarkers);
watch(() => [store.selectedGardenId, store.gardens], renderMarkers, { deep: true });
watch(() => [store.demoMapProduct, selectedTime().originTime, selectedTime().validHour], () => {
  drawField();
  settleVisualAfterPaint();
});
watch(() => props.basemap, () => {
  renderBoundaries();
  drawField();
  settleVisualAfterPaint();
});

onMounted(async () => {
  if (!mapElement.value) return;
  map = L.map(mapElement.value, {
    zoomControl: false,
    attributionControl: false,
    preferCanvas: true,
    zoomAnimation: false,
    fadeAnimation: false,
    markerZoomAnimation: false,
  }).setView([27.69, 118.02], 8);
  markers = L.layerGroup();
  map.on('movestart zoomstart', () => {
    emit('map-motion', true);
    visualReady.value = false;
    emit('visual-ready', false);
  });
  map.on('moveend zoomend', () => {
    emit('map-motion', false);
    drawField();
    settleVisualAfterPaint();
  });
  resizeObserver = new ResizeObserver(() => {
    if (!map) return;
    map.invalidateSize({ animate: false, pan: false });
    drawField();
    settleVisualAfterPaint();
  });
  resizeObserver.observe(mapElement.value);
  await nextTick();
  void loadLocalMap();
});

onUnmounted(() => {
  resizeObserver?.disconnect();
  cancelReadyFrames();
  if (map) {
    map.off();
    map.remove();
  }
  map = undefined;
});
</script>

<template>
  <div
    ref="mapElement"
    class="demo-map"
    role="region"
    aria-label="南平茶园本地边界地图与离线演示气象场"
    v-bind="{ 'data-basemap': props.basemap, 'data-map-state': mapState, 'data-visual-ready': visualReady }"
  >
    <span v-if="mapState === 'loading'" class="demo-map__state">正在载入授权的南平行政边界…</span>
    <span v-else-if="mapState === 'error'" class="demo-map__state demo-map__state--error">{{ mapError }}</span>
    <span class="demo-map__disclaimer">示意天气场 · 不代表实况雷达或卫星影像</span>
  </div>
</template>

<style scoped>
.demo-map {
  position: relative;
  min-height: 380px;
  height: 100%;
  overflow: hidden;
  border-radius: 18px;
  background-color: #b5cbaa;
}
.demo-map[data-basemap="terrain"] {
  background-color: #bdd0b0;
  background-image:
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 240 180'%3E%3Cg fill='none' stroke='%237d9c78' stroke-opacity='.36' stroke-width='1'%3E%3Cpath d='M-10 30C30 9 63 18 91 34s45 19 74 4 53-22 91-1M-20 56c36-20 72-19 100-3s43 24 71 9 54-19 89-5M-6 86c35-16 65-11 95 4s47 21 77 3 49-13 77 2M-15 120c40-12 70-3 97 11s48 20 77 5 49-12 77 1M-12 153c35-14 67-7 98 7s47 16 73 4 50-9 83 5'/%3E%3C/g%3E%3C/svg%3E"),
    linear-gradient(142deg, #e0e6c8 0%, #b1c8aa 48%, #92b7a0 100%);
}
.demo-map[data-basemap="light"] {
  background-color: #e7ebde;
  background-image: linear-gradient(145deg, #f5f4e8 0%, #d8e2d3 100%);
}
.demo-map[data-basemap="dark"] {
  background-color: #253b34;
  background-image:
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 240 180'%3E%3Cg fill='none' stroke='%2388a995' stroke-opacity='.24' stroke-width='1'%3E%3Cpath d='M-10 30C30 9 63 18 91 34s45 19 74 4 53-22 91-1M-20 56c36-20 72-19 100-3s43 24 71 9 54-19 89-5M-6 86c35-16 65-11 95 4s47 21 77 3 49-13 77 2M-15 120c40-12 70-3 97 11s48 20 77 5 49-12 77 1M-12 153c35-14 67-7 98 7s47 16 73 4 50-9 83 5'/%3E%3C/g%3E%3C/svg%3E"),
    linear-gradient(142deg, #344f43 0%, #293e36 52%, #20332f 100%);
}
.demo-map.leaflet-container { font: inherit; }
.demo-map__state {
  position: absolute;
  z-index: 900;
  top: 14px;
  left: 14px;
  padding: 8px 11px;
  border-radius: 9px;
  color: #294637;
  background: rgb(255 255 255 / 88%);
  font-size: 12px;
}
.demo-map__state--error { color: #982e28; }
.demo-map__disclaimer {
  position: absolute;
  z-index: 900;
  right: 12px;
  bottom: 12px;
  padding: 7px 9px;
  border: 1px solid rgb(255 255 255 / 60%);
  border-radius: 8px;
  color: #264539;
  background: rgb(249 248 233 / 90%);
  font-size: 12px;
  pointer-events: none;
}
</style>
