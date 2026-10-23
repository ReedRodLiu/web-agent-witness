<script setup lang="ts">
import { computed } from 'vue';
import PanelState from './PanelState.vue';
import type { Observation, ObservationValue, PanelResult } from '../types';

const props = defineProps<{ result: PanelResult<Observation> }>();

const metrics = computed(() => {
  if (props.result.status !== 'ready') return [];
  const values = props.result.value.measurements;
  return [
    { label: '气温', unit: '℃', field: 'airtemp_current_value', value: values.airtemp_current_value, time: values.airtemp_current_happenTime },
    { label: '相对湿度', unit: '%', field: 'rh_current_value', value: values.rh_current_value, time: values.rh_current_happenTime },
    { label: '1小时最小能见度', field: 'vis_min_1h_value', value: values.vis_min_1h_value, time: values.vis_min_1h_happenTime },
    { label: '风向', field: 'wind_current_dir_value', value: values.wind_current_dir_value, time: values.wind_current_happenTime },
    { label: '风速', unit: 'm/s', field: 'wind_current_speed_value', value: values.wind_current_speed_value, time: values.wind_current_happenTime },
    { label: '风力', field: 'wind_current_power_value', value: values.wind_current_power_value, time: values.wind_current_happenTime },
    { label: '1小时降水', unit: 'mm', field: 'rain_sum_1h_value', value: values.rain_sum_1h_value, time: values.rain_sum_1h_beginTime && values.rain_sum_1h_endTime ? `${values.rain_sum_1h_beginTime} — ${values.rain_sum_1h_endTime}` : null },
  ];
});

function display(value: ObservationValue): string {
  return value === null ? '—' : String(value);
}
</script>

<template>
  <PanelState v-if="props.result.status !== 'ready'" :result="props.result" />
  <div v-else class="observation-grid" v-bind="{ 'data-station': props.result.value.stationCode }">
    <div v-for="item in metrics" :key="item.field" class="observation-metric">
      <span class="metric-label">{{ item.label }}</span>
      <strong v-bind="{ 'data-source-field': item.field, 'data-source-null': item.value === null ? 'true' : undefined }" :title="item.value === null ? `源字段 ${item.field} 的值为 null` : `源字段 ${item.field}`">
        {{ display(item.value) }}<span v-if="item.unit" class="metric-unit"> {{ item.unit }}</span>
      </strong>
      <small>{{ item.time === null ? '源时次未提供' : item.time || '源时次未提供' }}</small>
    </div>
    <p class="station-source">观测站 {{ props.result.value.stationCode }} · 数值按样本原值展示，null 显示为“—”</p>
  </div>
</template>
