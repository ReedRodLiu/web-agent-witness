import { createSSRApp } from 'vue';
import { renderToString } from '@vue/server-renderer';
import { describe, expect, it } from 'vitest';
import ObservationPanel from '../src/components/ObservationPanel.vue';
import PanelState from '../src/components/PanelState.vue';
import type { Observation } from '../src/types';

// Synthetic F9271 values exercise zero/null rendering; the approved source has all-null values.
const syntheticObservation: Observation = {
  stationCode: 'F9271',
  measurements: {
    stationCode: 'F9271',
    airtemp_current_happenTime: '2026-10-22 20:00:00',
    airtemp_current_value: 0,
    rh_current_happenTime: '2026-10-22 20:00:00',
    rh_current_value: null,
    vis_min_1h_beginTime: null,
    vis_min_1h_endTime: null,
    vis_min_1h_happenTime: null,
    vis_min_1h_value: null,
    wind_current_happenTime: null,
    wind_current_dir_value: null,
    wind_current_speed_value: null,
    wind_current_power_value: null,
    rain_sum_1h_beginTime: null,
    rain_sum_1h_endTime: null,
    rain_sum_1h_value: 0,
  },
};

describe('weather status and observation components', () => {
  it('renders each failure and empty state distinctly and preserves HTTP/business reason text', async () => {
    const states = [
      [{ status: 'loading' }, '正在读取样本'],
      [{ status: 'empty' }, '暂无数据'],
      [{ status: 'notcaptured' }, '该数据未采集'],
      [{ status: 'invalid-source', message: 'bad schema' }, '加载失败'],
      [{ status: 'error', message: 'HTTP 503 响应失败。' }, 'HTTP 503 响应失败。'],
      [{ status: 'error', message: '业务接口返回代码 E1。' }, '业务接口返回代码 E1。'],
      [{ status: 'error', message: 'network failed' }, '加载失败'],
      [{ status: 'timeout' }, '请求超时'],
    ] as const;
    const rendered = await Promise.all(states.map(async ([result, visibleText]) => renderToString(createSSRApp(PanelState, { result }))));
    for (const [index, [, visibleText]] of states.entries()) expect(rendered[index]).toContain(visibleText);
    expect(rendered[4]).toContain('state-error');
    expect(rendered[5]).not.toBe(rendered[4]);
    expect(rendered[3]).toContain('state-invalid-source');
    expect(rendered[3]).toContain('invalid-source：源数据格式无效');
    expect(rendered[3]).toContain('title="bad schema"');
  });

  it('shows source zero as zero and source null as a separate dash state', async () => {
    const html = await renderToString(createSSRApp(ObservationPanel, { result: { status: 'ready', value: syntheticObservation } }));
    expect(html).toContain('data-source-field="airtemp_current_value"');
    expect(html).toContain('data-source-field="rh_current_value"');
    expect(html).toContain('data-source-null="true"');
    expect(html).toContain('>0<span class="metric-unit">℃</span>');
    expect(html).toContain('class="metric-unit">%</span>');
    expect(html).toContain('class="metric-unit">m/s</span>');
    expect(html).toContain('class="metric-unit">mm</span>');
    expect(html).toContain('>—<span class="metric-unit">%');
  });
});
