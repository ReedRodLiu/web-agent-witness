<script setup lang="ts">
import type { DataResult } from '../types';

type VisibleResult = { status: DataResult<unknown>['status'] | 'loading'; message?: string };
const props = defineProps<{ result: VisibleResult; label?: string | undefined }>();

const labels: Record<VisibleResult['status'], string> = {
  ready: '数据已就绪',
  loading: '正在读取样本',
  empty: '暂无数据',
  notcaptured: '该数据未采集',
  'invalid-source': '加载失败',
  error: '加载失败',
  timeout: '请求超时',
};
</script>

<template>
  <div v-if="props.result.status !== 'ready'" class="panel-state" :class="`state-${props.result.status}`" role="status" aria-live="polite">
    <strong>{{ props.label ?? labels[props.result.status] }}</strong>
    <span v-if="props.result.status === 'invalid-source'" :title="props.result.message">invalid-source：源数据格式无效</span>
    <span v-else-if="props.result.message">{{ props.result.message }}</span>
  </div>
</template>
