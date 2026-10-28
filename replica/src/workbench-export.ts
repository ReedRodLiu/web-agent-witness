import { buildDemoAdvice, demoRunTimeSource, DEMO_PROVENANCE } from './demo-model';
import type { FiveDayForecastRow, HourlyForecastRow } from './forecast-view-model';
import type { Garden } from './types';

function csvCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

export function buildForecastCsv(
  garden: Garden,
  runTime: string,
  hourIndex: number,
  hourly: readonly HourlyForecastRow[],
  daily: readonly FiveDayForecastRow[],
): string {
  const header = [
    '记录类型', '数据来源', '茶园编号', '茶园名称', '实况站号', '经度', '纬度', '起报批次',
    '有效时间', '天气', '气温（℃）', '最高气温（℃）', '最低气温（℃）', '降水（mm/h）',
    '相对湿度（%）', '风速（m/s）', '风向', '采摘适宜度（分）', '制茶适宜度（分）', '风险',
  ];
  const rows: (string | number | null)[][] = [header];
  for (const row of hourly) {
    const advice = buildDemoAdvice(garden, runTime, row.sourceIndex);
    rows.push([
      '逐小时', DEMO_PROVENANCE, garden.id, garden.name.trim(), garden.stationCode, garden.longitude, garden.latitude,
      demoRunTimeSource(runTime), row.sourceTime, row.weather, row.temperature, '', '', row.rain, row.humidity,
      row.windSpeed, row.windDirectionText, advice.pickingScore, advice.makingScore, row.teaFlightRisk,
    ]);
  }
  for (const row of daily) {
    rows.push([
      '逐日', DEMO_PROVENANCE, garden.id, garden.name.trim(), garden.stationCode, garden.longitude, garden.latitude,
      demoRunTimeSource(runTime), row.sourceTime, row.riskSummary, '', row.maxTemperature, row.minTemperature, '',
      '', row.windSpeed, row.windDirection ?? '', '', '', row.riskSummary,
    ]);
  }
  const selected = hourly.find((row) => row.sourceIndex === hourIndex);
  if (!selected) throw new RangeError('Selected demo hour is outside the current forecast.');
  return '\uFEFF' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function buildAdviceText(
  garden: Garden,
  runTime: string,
  hourIndex: number,
  advice: { pickingScore: number; makingScore: number; pickingText: string; makingText: string; riskLabel: string; riskDetails: string },
  selectedForecast: HourlyForecastRow,
): string {
  const stamp = selectedForecast.sourceTime;
  return [
    '茶园作业建议摘要',
    `数据来源：${DEMO_PROVENANCE}`,
    `茶园：${garden.id} · ${garden.name.trim()}`,
    `实况站号：${garden.stationCode}`,
    `登记坐标：${garden.longitude}, ${garden.latitude}`,
    `演示起报：${demoRunTimeSource(runTime)}`,
    `有效时次：${stamp}（第 ${hourIndex + 1} 小时）`,
    '',
    '当前天气',
    `天气：${selectedForecast.weather}`,
    `气温：${selectedForecast.temperature} ℃`,
    `湿度：${selectedForecast.humidity} %`,
    `风速：${selectedForecast.windSpeed} m/s`,
    `1小时降水：${selectedForecast.rain} mm`,
    '',
    '作业建议',
    `采摘适宜度：${advice.pickingScore} / 100 · ${advice.pickingText}`,
    `制茶适宜度：${advice.makingScore} / 100 · ${advice.makingText}`,
    `天气风险：${advice.riskLabel} · ${advice.riskDetails}`,
    '',
    '说明：以上为固定离线演示数据和规则评分，不是实时预报或生产调度指令。',
  ].join('\n');
}

export function safeGardenFilename(garden: Garden, kind: '预报' | '作业建议', extension: 'csv' | 'txt'): string {
  const name = garden.name.trim().replace(/[\\/:*?"<>|\s]+/g, '-').replace(/-+/g, '-');
  return `茶园-${garden.id}-${name}-${kind}-20261028.${extension}`;
}
