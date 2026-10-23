<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { LineChart } from 'echarts/charts';
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components';
import * as echarts from 'echarts/core';
import type { ECharts } from 'echarts/core';
import type { EChartsOption } from 'echarts';
import { CanvasRenderer } from 'echarts/renderers';
import type { FiveDayForecastRow } from '../forecast-view-model';

echarts.use([LineChart, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer]);

const props = defineProps<{ rows: readonly FiveDayForecastRow[] }>();
const emit = defineEmits<{ 'chart-state': [state: 'loading' | 'ready' | 'error'] }>();
const chartLifecycle = ref<'loading' | 'ready' | 'error'>('loading');
let chart: ECharts | undefined;
let observer: ResizeObserver | undefined;
const container = ref<HTMLDivElement | null>(null);

function token(name: string): string {
  return container.value ? getComputedStyle(container.value).getPropertyValue(name).trim() : '';
}

function chartOption(): EChartsOption {
  const text = token('--color-body-text');
  const muted = token('--color-body-muted');
  const gridLine = token('--color-line');
  return {
    animation: false,
    tooltip: { show: false },
    grid: { left: 48, right: 18, top: 36, bottom: 34, containLabel: false },
    legend: { data: ['最高气温', '最低气温'], selectedMode: false, top: 0, textStyle: { color: text } },
    xAxis: {
      type: 'category',
      data: props.rows.map((row) => row.dateLabel),
      boundaryGap: false,
      axisTick: { show: false },
      axisLine: { lineStyle: { color: gridLine } },
      axisLabel: { color: muted, fontSize: 12, interval: 0 },
    },
    yAxis: {
      type: 'value',
      scale: true,
      axisTick: { show: false },
      axisLine: { show: false },
      axisLabel: { color: muted, fontSize: 12, formatter: '{value} ℃' },
      splitLine: { lineStyle: { color: gridLine, opacity: 0.32 } },
    },
    series: [
      {
        name: '最高气温',
        type: 'line',
        data: props.rows.map((row) => row.maxTemperature),
        symbol: 'circle',
        symbolSize: 7,
        connectNulls: false,
        lineStyle: { width: 2, color: token('--seed-gold') },
        itemStyle: { color: token('--seed-gold') },
        emphasis: { disabled: true },
        animation: false,
      },
      {
        name: '最低气温',
        type: 'line',
        data: props.rows.map((row) => row.minTemperature),
        symbol: 'circle',
        symbolSize: 7,
        connectNulls: false,
        lineStyle: { width: 2, color: token('--seed-cyan') },
        itemStyle: { color: token('--seed-cyan') },
        emphasis: { disabled: true },
        animation: false,
      },
    ],
  };
}

function setChartLifecycle(state: 'loading' | 'ready' | 'error') {
  chartLifecycle.value = state;
  emit('chart-state', state);
}

function renderChart(): void {
  if (!chart) return;
  setChartLifecycle('loading');
  try {
    chart.setOption(chartOption(), { notMerge: true, lazyUpdate: false });
  } catch {
    setChartLifecycle('error');
  }
}

function onChartFinished() {
  setChartLifecycle('ready');
}

onMounted(() => {
  if (!container.value) {
    setChartLifecycle('error');
    return;
  }
  chart = echarts.init(container.value, undefined, { renderer: 'canvas' });
  chart.on('finished', onChartFinished);
  renderChart();
  observer = new ResizeObserver(() => {
    if (!chart) return;
    setChartLifecycle('loading');
    chart.resize();
  });
  observer.observe(container.value);
});

watch(() => props.rows, renderChart, { deep: true, flush: 'post' });

onBeforeUnmount(() => {
  observer?.disconnect();
  chart?.dispose();
  chart = undefined;
});
</script>

<template>
  <div ref="container" class="five-day-temperature-chart" role="img" aria-label="五天最高与最低气温趋势图；每日气温和天气风险详见下方列表" v-bind="{ 'data-chart-render-state': chartLifecycle }" />
</template>
