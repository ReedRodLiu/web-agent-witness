import type { DataResult, Forecast, ForecastPoint } from './types';

export interface HourlyForecastRow {
  sourceIndex: number;
  sourceTime: string;
  temperature: string | number | null;
  humidity: string | number | null;
  visibility: string | number | null;
  weather: string;
  windSpeed: string | number | null;
  windDirection: string | number | null;
  windDirectionText: string;
  windPower: string | number | null;
  rain: string | number | null;
  teaFlight: number | null;
  teaFlightRisk: string;
}

export interface DailyRiskItem {
  id: 'freeze' | 'drought' | 'highTemp' | 'rainy';
  label: string;
  value: number | null;
  severity: string;
}

export interface FiveDayForecastRow {
  sourceIndex: number;
  sourceTime: string;
  dateLabel: string;
  minTemperature: number | null;
  maxTemperature: number | null;
  windSpeed: number | null;
  windDirection: string | null;
  windDirectionDegrees: number | null;
  windPower: number | null;
  risks: readonly DailyRiskItem[];
  riskSummary: string;
}

const RISK_FIELDS = [
  { id: 'freeze', field: 'tea_freeze24_value', label: '寒冻害' },
  { id: 'drought', field: 'tea_drought24_value', label: '干旱' },
  { id: 'highTemp', field: 'tea_hightemp24_value', label: '高温' },
  { id: 'rainy', field: 'tea_rainy24_value', label: '连阴雨' },
] as const;
const SEVERITY = ['无', '轻度', '中度', '重度', '严重'] as const;
const HOUR_MS = 60 * 60 * 1000;
const DAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;

function invalid(message: string): DataResult<never> {
  return { status: 'invalid-source', message };
}

function parseSourceTime(value: string): number | undefined {
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) return undefined;
  const [date, time] = value.split(' ');
  if (!date || !time) return undefined;
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute, second] = time.split(':').map(Number);
  const timestamp = Date.UTC(year ?? 0, (month ?? 0) - 1, day ?? 0, hour ?? -1, minute ?? -1, second ?? -1);
  const parsed = new Date(timestamp);
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== (month ?? 0) - 1
    || parsed.getUTCDate() !== day || parsed.getUTCHours() !== hour
    || parsed.getUTCMinutes() !== minute || parsed.getUTCSeconds() !== second) return undefined;
  return timestamp;
}

function formatSourceTime(timestamp: number): string {
  const date = new Date(timestamp);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
}

function formatDateLabel(timestamp: number): string {
  const date = new Date(timestamp);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getUTCMonth() + 1}月${pad(date.getUTCDate())}日 ${DAY_NAMES[date.getUTCDay()]}`;
}

function formatHourLabel(timestamp: number): string {
  const date = new Date(timestamp);
  return `${String(date.getUTCHours()).padStart(2, '0')}:00 起`;
}

function teaFlightRisk(value: number | null): string {
  if (value === null) return '—';
  if (value === 1) return '较高';
  if (value === 2) return '高';
  if (value === 3) return '很高';
  return '无';
}

function getArray(point: ForecastPoint, key: string, length: number): readonly unknown[] | undefined {
  const value = point[key];
  return Array.isArray(value) && value.length === length ? value : undefined;
}

function numericArray(point: ForecastPoint, key: string, length: number): readonly (number | null)[] | undefined {
  const value = getArray(point, key, length);
  if (!value || value.some((item) => item !== null && (typeof item !== 'number' || !Number.isFinite(item)))) return undefined;
  return value as readonly (number | null)[];
}

function stringArray(point: ForecastPoint, key: string, length: number): readonly string[] | undefined {
  const value = getArray(point, key, length);
  if (!value || value.some((item) => typeof item !== 'string')) return undefined;
  return value as readonly string[];
}

function checkAttributes(forecast: Forecast, expectedInterval: string, count: number): number | undefined {
  const { beginTime, endTime, timeInterval } = forecast.attributes;
  const begin = parseSourceTime(beginTime);
  const end = parseSourceTime(endTime);
  if (begin === undefined || end === undefined || timeInterval !== expectedInterval) return undefined;
  const interval = Number(timeInterval);
  if (!Number.isInteger(interval) || interval <= 0 || end !== begin + interval * count * HOUR_MS) return undefined;
  return begin;
}

function singlePoint(forecast: Forecast): ForecastPoint | undefined {
  return forecast.points.length === 1 ? forecast.points[0] : undefined;
}

export function buildHourlyRows(forecast: Forecast): DataResult<readonly HourlyForecastRow[]> {
  const begin = checkAttributes(forecast, '1', 24);
  const point = singlePoint(forecast);
  if (begin === undefined || !point) return invalid('逐小时源时次或区间与样本结构不一致。');
  const temperature = numericArray(point, 't2m_value', 24);
  const humidity = numericArray(point, 'rh2m_value', 24);
  const visibility = numericArray(point, 'vis_value', 24);
  const windSpeed = numericArray(point, '10uv_speed_value', 24);
  const windDirection = numericArray(point, '10uv_dir_value', 24);
  const windDirectionText = stringArray(point, '10uv_dir_desc_value', 24);
  const windPower = numericArray(point, '10uv_power_value', 24);
  const rain = numericArray(point, 'rain_value', 24);
  const teaFlight = numericArray(point, 'tea_flight_value', 24);
  const weather = stringArray(point, 'weatherdesc_current_value', 24);
  if (!temperature || !humidity || !visibility || !windSpeed || !windDirection || !windDirectionText
    || !windPower || !rain || !teaFlight || !weather) {
    return invalid('逐小时数组与样本结构不一致。');
  }
  return {
    status: 'ready',
    value: Array.from({ length: 24 }, (_, sourceIndex) => ({
      sourceIndex,
      sourceTime: formatSourceTime(begin + sourceIndex * HOUR_MS),
      temperature: temperature[sourceIndex] ?? null,
      humidity: humidity[sourceIndex] ?? null,
      visibility: visibility[sourceIndex] ?? null,
      weather: weather[sourceIndex] ?? '',
      windSpeed: windSpeed[sourceIndex] ?? null,
      windDirection: windDirection[sourceIndex] ?? null,
      windDirectionText: windDirectionText[sourceIndex] ?? '',
      windPower: windPower[sourceIndex] ?? null,
      rain: rain[sourceIndex] ?? null,
      teaFlight: teaFlight[sourceIndex] ?? null,
      teaFlightRisk: teaFlightRisk(teaFlight[sourceIndex] ?? null),
    })),
  };
}

export function buildFiveDayRows(daily: Forecast): DataResult<readonly FiveDayForecastRow[]> {
  const dailyBegin = checkAttributes(daily, '24', 5);
  const dailyPoint = singlePoint(daily);
  if (dailyBegin === undefined || !dailyPoint) return invalid('五天预报源时次或区间与样本结构不一致。');
  const minTemperature = numericArray(dailyPoint, 'airtemp_min_24h_value', 5);
  const maxTemperature = numericArray(dailyPoint, 'airtemp_max_24h_value', 5);
  const windSpeed = numericArray(dailyPoint, '10uv24_speed_value', 5);
  const windDirection = stringArray(dailyPoint, '10uv24_dir_desc_value', 5);
  const windDirectionDegrees = numericArray(dailyPoint, '10uv24_dir_value', 5);
  const windPower = numericArray(dailyPoint, '10uv24_power_value', 5);
  const risks = Object.fromEntries(RISK_FIELDS.map(({ field }) => [field, numericArray(dailyPoint, field, 5)]));
  if (!minTemperature || !maxTemperature || !windSpeed || !windDirection || !windDirectionDegrees || !windPower
    || RISK_FIELDS.some(({ field }) => !risks[field])) {
    return invalid('五天预报数组与样本结构不一致。');
  }
  for (const { field } of RISK_FIELDS) {
    const values = risks[field];
    if (!values || values.some((value) => value !== null && (!Number.isInteger(value) || value < 0 || value > 4))) {
      return invalid('天气风险值不在已核定的 0 至 4 范围内。');
    }
  }
  const value = Array.from({ length: 5 }, (_, sourceIndex): FiveDayForecastRow => {
    const riskItems = RISK_FIELDS.map(({ id, field, label }): DailyRiskItem => {
      const score = risks[field]?.[sourceIndex] ?? null;
      return { id, label, value: score, severity: score === null ? '未提供' : SEVERITY[score] ?? '未提供' };
    });
    const highest = riskItems.reduce<DailyRiskItem | undefined>((current, item) => {
      if (item.value === null || item.value === 0) return current;
      return current && current.value !== null && current.value >= item.value ? current : item;
    }, undefined);
    const allRiskValuesMissing = riskItems.every((item) => item.value === null);
    return {
      sourceIndex,
      sourceTime: formatSourceTime(dailyBegin + sourceIndex * 24 * HOUR_MS),
      dateLabel: formatDateLabel(dailyBegin + sourceIndex * 24 * HOUR_MS),
      minTemperature: minTemperature[sourceIndex] ?? null,
      maxTemperature: maxTemperature[sourceIndex] ?? null,
      windSpeed: windSpeed[sourceIndex] ?? null,
      windDirection: windDirection[sourceIndex] ?? null,
      windDirectionDegrees: windDirectionDegrees[sourceIndex] ?? null,
      windPower: windPower[sourceIndex] ?? null,
      risks: riskItems,
      riskSummary: allRiskValuesMissing
        ? '风险数据未提供'
        : highest
          ? `${highest.label} · ${highest.severity}${riskItems.some((item) => item.value === null) ? '；部分值未提供' : ''}`
          : riskItems.some((item) => item.value === null) ? '部分风险值未提供' : '无风险等级',
    };
  });
  return { status: 'ready', value };
}

export interface TwelveHourWeatherSlot {
  sourceIndex: number;
  sourceTime: string;
  label: string;
}

export function buildTwelveHourWeatherSlots(daily: Forecast, twelveHour: Forecast): DataResult<readonly TwelveHourWeatherSlot[]> {
  const dailyBegin = checkAttributes(daily, '24', 5);
  const dailyPoint = singlePoint(daily);
  const twelveBegin = checkAttributes(twelveHour, '12', 10);
  const twelvePoint = singlePoint(twelveHour);
  if (dailyBegin === undefined || !dailyPoint || twelveBegin === undefined || !twelvePoint
    || dailyBegin !== twelveBegin
    || daily.attributes.endTime !== twelveHour.attributes.endTime
    || daily.attributes.predictionTime !== twelveHour.attributes.predictionTime) {
    return invalid('12 小时天气时次无法与五天样本逐槽对应。');
  }
  const weather = stringArray(twelvePoint, 'weatherdesc_max_12h_value', 10);
  if (!weather) return invalid('12 小时天气数组与样本结构不一致。');
  return {
    status: 'ready',
    value: weather.map((description, sourceIndex) => {
      const slotTime = twelveBegin + sourceIndex * 12 * HOUR_MS;
      return { sourceIndex, sourceTime: formatSourceTime(slotTime), label: `${formatHourLabel(slotTime)} ${description}` };
    }),
  };
}

export function sourceTimeKey(forecast: Forecast): string {
  return `${forecast.attributes.beginTime}|${forecast.attributes.endTime}|${forecast.attributes.timeInterval}|${JSON.stringify(forecast.points)}`;
}
