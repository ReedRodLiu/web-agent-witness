import { weatherAdapter, type WeatherAdapter } from './adapter';
import type { Forecast, ForecastPoint, ForecastProduct, Garden, GardenId, Observation, TeaIndexProduct, WeatherGridProduct } from './types';

export const DEMO_RUN_TIMES = ['2026-10-28T08:00', '2026-10-28T20:00'] as const;
export type DemoRunTime = (typeof DEMO_RUN_TIMES)[number];
export type DemoMapProduct = WeatherGridProduct | TeaIndexProduct;

export const DEMO_MAP_PRODUCTS: readonly { id: DemoMapProduct; label: string; unit: string; category: 'weather' | 'index' }[] = [
  { id: 'rain', label: '降水回波', unit: 'mm/h', category: 'weather' },
  { id: 'tmax24', label: '最高气温', unit: '℃', category: 'weather' },
  { id: 'tmin24', label: '最低气温', unit: '℃', category: 'weather' },
  { id: '10uv24', label: '风速', unit: 'm/s', category: 'weather' },
  { id: 'rh2ma24', label: '相对湿度', unit: '%', category: 'weather' },
  { id: 'picking', label: '采摘适宜度', unit: '分', category: 'index' },
  { id: 'making', label: '制茶适宜度', unit: '分', category: 'index' },
];

export const DEMO_PROVENANCE = '离线演示 · 固定数据 · 非实时预报';

export interface DemoLegendStop {
  min: number;
  label: string;
  color: string;
}

export const DEMO_LEGENDS: Record<DemoMapProduct, readonly DemoLegendStop[]> = {
  rain: [
    { min: 0, label: '无回波', color: '#acd9d3' },
    { min: 0.35, label: '0.35–0.99', color: '#68c6d2' },
    { min: 1, label: '1–1.99', color: '#2197c8' },
    { min: 2, label: '≥ 2', color: '#0b61ad' },
  ],
  tmax24: [
    { min: 0, label: '< 20', color: '#c9dea3' },
    { min: 20, label: '20–22.9', color: '#f0c878' },
    { min: 23, label: '23–25.9', color: '#ee9861' },
    { min: 26, label: '≥ 26', color: '#c45a43' },
  ],
  tmin24: [
    { min: 0, label: '< 10', color: '#427d77' },
    { min: 10, label: '10–12.9', color: '#82b6a7' },
    { min: 13, label: '13–15.9', color: '#cc8993' },
    { min: 16, label: '≥ 16', color: '#a35d68' },
  ],
  '10uv24': [
    { min: 0, label: '< 2', color: '#547e7a' },
    { min: 2, label: '2–2.9', color: '#81a6a3' },
    { min: 3, label: '3–3.9', color: '#af94be' },
    { min: 4, label: '≥ 4', color: '#8a6d9f' },
  ],
  rh2ma24: [
    { min: 0, label: '< 60', color: '#d7d391' },
    { min: 60, label: '60–69', color: '#9ac8a5' },
    { min: 70, label: '70–79', color: '#54a7a1' },
    { min: 80, label: '≥ 80', color: '#2d7f8c' },
  ],
  picking: [
    { min: 0, label: '< 45', color: '#bf765f' },
    { min: 45, label: '45–64', color: '#d6b96b' },
    { min: 65, label: '65–81', color: '#75a66f' },
    { min: 82, label: '≥ 82', color: '#32765a' },
  ],
  making: [
    { min: 0, label: '< 45', color: '#b97362' },
    { min: 45, label: '45–64', color: '#d0af68' },
    { min: 65, label: '65–81', color: '#7aa26d' },
    { min: 82, label: '≥ 82', color: '#2c6d56' },
  ],
};

export function demoFieldColor(product: DemoMapProduct, value: number): string {
  const stops = DEMO_LEGENDS[product];
  const first = stops[0];
  if (!first) return '#a7b9a7';
  if (value < first.min) return first.color;
  const upperIndex = stops.findIndex((stop) => stop.min > value);
  if (upperIndex < 0) return stops[stops.length - 1]?.color ?? first.color;
  const lower = stops[upperIndex - 1] ?? first;
  const upper = stops[upperIndex];
  if (!upper) return lower.color;
  const progress = clamp((value - lower.min) / (upper.min - lower.min), 0, 1);
  const channel = (color: string, offset: number) => Number.parseInt(color.slice(offset, offset + 2), 16);
  const blend = (offset: number) => Math.round(channel(lower.color, offset) + (channel(upper.color, offset) - channel(lower.color, offset)) * progress);
  return `#${[blend(1), blend(3), blend(5)].map((part) => part.toString(16).padStart(2, '0')).join('')}`;
}

interface GardenProfile {
  temperature: number;
  humidity: number;
  wind: number;
  rainOffset: number;
  coolness: number;
}

const GARDEN_PROFILES: Record<GardenId, GardenProfile> = {
  79: { temperature: 19.2, humidity: 68, wind: 1.8, rainOffset: 0, coolness: 0 },
  77: { temperature: 18.4, humidity: 73, wind: 2.2, rainOffset: 1, coolness: 1 },
  76: { temperature: 20.1, humidity: 65, wind: 1.4, rainOffset: 2, coolness: 0 },
  75: { temperature: 19.6, humidity: 76, wind: 2.7, rainOffset: 3, coolness: 1 },
  74: { temperature: 17.8, humidity: 79, wind: 2.1, rainOffset: 4, coolness: 2 },
  73: { temperature: 20.7, humidity: 62, wind: 1.6, rainOffset: 5, coolness: 0 },
  62: { temperature: 18.9, humidity: 71, wind: 3.1, rainOffset: 6, coolness: 2 },
  59: { temperature: 21.3, humidity: 59, wind: 2.5, rainOffset: 7, coolness: 0 },
};

const GARDEN_IDS = [79, 77, 76, 75, 74, 73, 62, 59] as const;
const HOUR_MS = 60 * 60 * 1000;

export function normalizeDemoRunTime(value?: string): DemoRunTime {
  if (!value) return DEMO_RUN_TIMES[0];
  const normalized = value.trim().replace(' ', 'T');
  return DEMO_RUN_TIMES.find((runTime) => normalized === runTime || normalized === runTime + ':00') ?? DEMO_RUN_TIMES[0];
}

export function demoRunTimeSource(value: string): string {
  return normalizeDemoRunTime(value).replace('T', ' ') + ':00';
}

function runIndex(value: string): number {
  return normalizeDemoRunTime(value) === DEMO_RUN_TIMES[1] ? 1 : 0;
}

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value));
}

function rounded(value: number): number {
  return Math.round(value * 10) / 10;
}

function addHours(sourceTime: string, hours: number): string {
  const timestamp = Date.parse(sourceTime.replace(' ', 'T') + 'Z') + hours * HOUR_MS;
  const date = new Date(timestamp);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
}

function hourlyTemperature(id: GardenId, hour: number, run: string): number {
  const profile = GARDEN_PROFILES[id];
  const localHour = (hour + (runIndex(run) === 1 ? 12 : 0)) % 24;
  const daylight = Math.sin(((localHour - 7) / 24) * Math.PI * 2) * 3.2;
  return rounded(profile.temperature + daylight);
}

function hourlyHumidity(id: GardenId, hour: number, run: string): number {
  const profile = GARDEN_PROFILES[id];
  return clamp(Math.round(profile.humidity - Math.sin(((hour + runIndex(run) * 12) / 24) * Math.PI * 2) * 8), 38, 98);
}

function hourlyWind(id: GardenId, hour: number, run: string): number {
  const profile = GARDEN_PROFILES[id];
  const step = (GARDEN_IDS.indexOf(id) * 5 + hour * 3 + runIndex(run) * 7) % 9;
  return rounded(profile.wind + step * 0.25);
}

function hourlyRain(id: GardenId, hour: number, run: string): number {
  const profile = GARDEN_PROFILES[id];
  const pulse = (profile.rainOffset + hour * 5 + runIndex(run) * 7) % 17;
  return pulse >= 12 ? rounded((pulse - 11) * 0.35) : 0;
}

function dailyTemperature(id: GardenId, day: number, run: string): { min: number; max: number } {
  const profile = GARDEN_PROFILES[id];
  const runDelta = runIndex(run) === 1 ? 0.5 : 0;
  const max = rounded(profile.temperature + 5.8 + runDelta + ((GARDEN_IDS.indexOf(id) + day) % 3) * 0.6);
  const min = rounded(profile.temperature - 7.5 + runDelta - profile.coolness - day * 0.35);
  return { min, max };
}

function dailyRain(id: GardenId, day: number, run: string): number {
  let total = 0;
  for (let hour = 0; hour < 24; hour += 1) total += hourlyRain(id, (hour + day * 3) % 24, run);
  return rounded(total);
}

function cardinalDirection(degrees: number): string {
  return ['北', '东北', '东', '东南', '南', '西南', '西', '西北'][Math.round(degrees / 45) % 8] ?? '北';
}

function forecastPoint(garden: Garden, values: Record<string, readonly (number | string | null)[]>): ForecastPoint {
  return {
    dataCode: `offline-demo-${garden.id}`,
    lon: garden.longitude,
    lat: garden.latitude,
    levels: '地面',
    timeSplit: [],
    ...values,
  };
}

export function buildDemoForecast(garden: Garden, product: ForecastProduct, requestedRun?: string): Forecast {
  const run = normalizeDemoRunTime(requestedRun);
  const sourceRun = demoRunTimeSource(run);
  if (product === 'hourly') {
    const hours = Array.from({ length: 24 }, (_, index) => index);
    const directions = hours.map((hour) => (GARDEN_IDS.indexOf(garden.id) * 31 + hour * 17 + runIndex(run) * 11) % 360);
    const temperatures = hours.map((hour) => hourlyTemperature(garden.id, hour, run));
    const humidity = hours.map((hour) => hourlyHumidity(garden.id, hour, run));
    const windSpeed = hours.map((hour) => hourlyWind(garden.id, hour, run));
    const rain = hours.map((hour) => hourlyRain(garden.id, hour, run));
    const point = forecastPoint(garden, {
      t2m_value: temperatures,
      rh2m_value: humidity,
      vis_value: hours.map((hour) => rounded(8 + ((hour + GARDEN_IDS.indexOf(garden.id)) % 6) * 0.6)),
      '10uv_speed_value': windSpeed,
      '10uv_dir_value': directions,
      '10uv_dir_desc_value': directions.map(cardinalDirection),
      '10uv_power_value': windSpeed.map((speed) => Math.max(1, Math.ceil(speed / 1.8))),
      rain_value: rain,
      tea_flight_value: rain.map((amount, index) => amount > 1.2 ? 2 : windSpeed[index]! > 4 ? 1 : 0),
      weatherdesc_current_value: rain.map((amount, index) => amount > 0.8 ? '阵雨' : temperatures[index]! > 23 ? '晴间多云' : '多云'),
    });
    return {
      attributes: { predictionTime: sourceRun, timeInterval: '1', beginTime: sourceRun, endTime: addHours(sourceRun, 24) },
      points: [point],
    };
  }

  if (product === 'daily') {
    const days = Array.from({ length: 5 }, (_, index) => index);
    const minimums = days.map((day) => dailyTemperature(garden.id, day, run).min);
    const maximums = days.map((day) => dailyTemperature(garden.id, day, run).max);
    const rain = days.map((day) => dailyRain(garden.id, day, run));
    const humidity = days.map((day) => hourlyHumidity(garden.id, Math.min(day * 5, 23), run));
    const point = forecastPoint(garden, {
      airtemp_min_24h_value: minimums,
      airtemp_max_24h_value: maximums,
      '10uv24_speed_value': days.map((day) => hourlyWind(garden.id, day * 4, run)),
      '10uv24_dir_desc_value': days.map((day) => cardinalDirection((day * 47 + GARDEN_IDS.indexOf(garden.id) * 29) % 360)),
      '10uv24_dir_value': days.map((day) => (day * 47 + GARDEN_IDS.indexOf(garden.id) * 29) % 360),
      '10uv24_power_value': days.map((day) => Math.max(1, Math.ceil(hourlyWind(garden.id, day * 4, run) / 1.8))),
      tea_freeze24_value: days.map((day) => minimums[day]! < 6 ? 1 : 0),
      tea_drought24_value: days.map((day) => humidity[day]! < 56 ? 1 : 0),
      tea_hightemp24_value: days.map((day) => maximums[day]! > 29 ? 1 : 0),
      tea_rainy24_value: days.map((day) => rain[day]! >= 9 ? 2 : rain[day]! >= 5 ? 1 : 0),
    });
    return {
      attributes: { predictionTime: sourceRun, timeInterval: '24', beginTime: sourceRun, endTime: addHours(sourceRun, 120) },
      points: [point],
    };
  }

  const slots = Array.from({ length: 10 }, (_, index) => index);
  const point = forecastPoint(garden, {
    weatherdesc_max_12h_value: slots.map((index) => {
      const hour = (index * 12) % 24;
      const rain = hourlyRain(garden.id, hour, run);
      return rain > 0.8 ? '间歇性阵雨' : hourlyTemperature(garden.id, hour, run) > 23 ? '晴间多云' : '多云';
    }),
  });
  return {
    attributes: { predictionTime: sourceRun, timeInterval: '12', beginTime: sourceRun, endTime: addHours(sourceRun, 120) },
    points: [point],
  };
}

export function buildDemoObservation(garden: Garden): Observation {
  const sharedStation = garden.stationCode === 'F9271';
  const stationGardenId = sharedStation ? 75 : garden.id;
  const profile = GARDEN_PROFILES[stationGardenId];
  const currentTime = '2026-10-28 08:00:00';
  const temperature = rounded(profile.temperature);
  const humidity = profile.humidity;
  const wind = profile.wind;
  const rain = hourlyRain(stationGardenId, 7, DEMO_RUN_TIMES[0]);
  return {
    stationCode: garden.stationCode,
    measurements: {
      stationCode: garden.stationCode,
      airtemp_current_happenTime: currentTime,
      airtemp_current_value: temperature,
      rh_current_happenTime: currentTime,
      rh_current_value: humidity,
      vis_min_1h_beginTime: '2026-10-28 07:00:00',
      vis_min_1h_endTime: currentTime,
      vis_min_1h_happenTime: currentTime,
      vis_min_1h_value: rounded(9.2 - GARDEN_IDS.indexOf(stationGardenId) * 0.25),
      wind_current_happenTime: currentTime,
      wind_current_dir_value: 48 + GARDEN_IDS.indexOf(stationGardenId) * 17,
      wind_current_speed_value: wind,
      wind_current_power_value: Math.max(1, Math.ceil(wind / 1.8)),
      rain_sum_1h_beginTime: '2026-10-28 07:00:00',
      rain_sum_1h_endTime: currentTime,
      rain_sum_1h_value: rain,
    },
  };
}

export interface DemoAdvice {
  pickingScore: number;
  makingScore: number;
  pickingText: string;
  makingText: string;
  riskLabel: string;
  riskDetails: string;
}

export function buildDemoAdvice(garden: Garden, run: string, hourIndex: number): DemoAdvice {
  const hour = clamp(Math.trunc(hourIndex), 0, 23);
  const hourly = buildDemoForecast(garden, 'hourly', run);
  const daily = buildDemoForecast(garden, 'daily', run);
  const point = hourly.points[0];
  const dailyPoint = daily.points[0];
  if (!point || !dailyPoint) throw new Error('The deterministic demo forecast is missing its point.');
  const temperature = (point.t2m_value as readonly number[])[hour] ?? 18;
  const humidity = (point.rh2m_value as readonly number[])[hour] ?? 70;
  const wind = (point['10uv_speed_value'] as readonly number[])[hour] ?? 2;
  const rain = (point.rain_value as readonly number[])[hour] ?? 0;
  const firstDayRisks = [
    ['寒冻害', (dailyPoint.tea_freeze24_value as readonly number[])[0] ?? 0],
    ['干旱', (dailyPoint.tea_drought24_value as readonly number[])[0] ?? 0],
    ['高温', (dailyPoint.tea_hightemp24_value as readonly number[])[0] ?? 0],
    ['连阴雨', (dailyPoint.tea_rainy24_value as readonly number[])[0] ?? 0],
  ] as const;
  const activeRisks = firstDayRisks.filter(([, value]) => value > 0);
  const pickingScore = clamp(Math.round(100 - rain * 18 - Math.max(0, wind - 2) * 8 - Math.abs(temperature - 20) * 2 - Math.abs(humidity - 70) * 0.16), 0, 100);
  const makingScore = clamp(Math.round(100 - rain * 10 - Math.max(0, wind - 3) * 5 - Math.abs(temperature - 23) * 1.7 - Math.abs(humidity - 66) * 0.42), 0, 100);
  const phrase = (score: number) => score >= 82 ? '适宜，可安排在上午完成' : score >= 65 ? '较适宜，避开降水与大风时段' : '暂缓露天作业，等待条件改善';
  return {
    pickingScore,
    makingScore,
    pickingText: phrase(pickingScore),
    makingText: phrase(makingScore),
    riskLabel: activeRisks.length ? '需留意' : '风险较低',
    riskDetails: activeRisks.length ? activeRisks.map(([label, value]) => `${label} ${value}级`).join('、') : '固定演示时段内未达到高风险等级',
  };
}

function dailyAt(garden: Garden, dayIndex: number, run: string): { min: number; max: number } {
  return dailyTemperature(garden.id, clamp(Math.trunc(dayIndex), 0, 4), run);
}

export interface DemoMapSample {
  value: number;
  unit: string;
  label: string;
  validTime: string;
}

export function getDemoMapValueForGarden(garden: Garden, product: DemoMapProduct, run: string, hourIndex: number): DemoMapSample {
  const hour = clamp(Math.trunc(hourIndex), 0, 23);
  const sourceRun = demoRunTimeSource(run);
  const validTime = addHours(sourceRun, hour);
  const hourly = product === 'rain' || product === '10uv24' || product === 'rh2ma24'
    || product === 'picking' || product === 'making'
    ? buildDemoForecast(garden, 'hourly', run).points[0]
    : undefined;
  const advice = product === 'picking' || product === 'making' ? buildDemoAdvice(garden, run, hour) : undefined;
  let value: number;
  let unit: string;
  let label: string;
  if (product === 'rain') {
    value = (hourly?.rain_value as readonly number[] | undefined)?.[hour] ?? 0;
    unit = 'mm/h';
    label = '降水回波';
  } else if (product === 'tmax24') {
    value = dailyAt(garden, Math.floor(hour / 6), run).max;
    unit = '℃';
    label = '最高气温';
  } else if (product === 'tmin24') {
    value = dailyAt(garden, Math.floor(hour / 6), run).min;
    unit = '℃';
    label = '最低气温';
  } else if (product === '10uv24') {
    value = (hourly?.['10uv_speed_value'] as readonly number[] | undefined)?.[hour] ?? 0;
    unit = 'm/s';
    label = '风速';
  } else if (product === 'rh2ma24') {
    value = (hourly?.rh2m_value as readonly number[] | undefined)?.[hour] ?? 0;
    unit = '%';
    label = '相对湿度';
  } else if (product === 'picking') {
    value = advice?.pickingScore ?? 0;
    unit = '分';
    label = '采摘适宜度';
  } else {
    value = advice?.makingScore ?? 0;
    unit = '分';
    label = '制茶适宜度';
  }
  return { value, unit, label, validTime };
}

export function createDemoFieldSampler(product: DemoMapProduct, run: string, hour: number, gardens: readonly Garden[]) {
  const anchors = gardens.map((garden) => ({
    garden,
    sample: getDemoMapValueForGarden(garden, product, run, hour),
  }));
  const first = anchors[0]?.sample ?? {
    value: 0,
    unit: '',
    label: product,
    validTime: addHours(demoRunTimeSource(run), hour),
  };
  return (longitude: number, latitude: number): DemoMapSample => {
    let weighted = 0;
    let weightTotal = 0;
    if (product === 'rain') {
      for (const { garden, sample } of anchors) {
        const distance = (longitude - garden.longitude) ** 2 + (latitude - garden.latitude) ** 2;
        if (distance < 1e-12) return sample;
        const weight = Math.exp(-distance / 0.003);
        weighted += sample.value * weight;
        weightTotal += weight;
      }
      const coverage = 1 - Math.exp(-weightTotal * 7);
      return { ...first, value: rounded(weightTotal ? (weighted / weightTotal) * coverage : 0) };
    }
    for (const { garden, sample } of anchors) {
      const distance = (longitude - garden.longitude) ** 2 + (latitude - garden.latitude) ** 2;
      if (distance < 1e-12) return sample;
      const weight = 1 / (distance + 0.00008);
      weighted += sample.value * weight;
      weightTotal += weight;
    }
    return { ...first, value: rounded(weightTotal ? weighted / weightTotal : 0) };
  };
}

export function sampleDemoField(product: DemoMapProduct, run: string, hour: number, longitude: number, latitude: number, gardens: readonly Garden[]): DemoMapSample {
  return createDemoFieldSampler(product, run, hour, gardens)(longitude, latitude);
}

export const demoWeatherAdapter: WeatherAdapter = {
  listGardens: () => weatherAdapter.listGardens(),
  loadFixedContent: () => weatherAdapter.loadFixedContent(),
  loadIndexProducts: () => weatherAdapter.loadIndexProducts(),
  async loadObservation(gardenId: GardenId) {
    const result = weatherAdapter.listGardens();
    if (result.status !== 'ready') return { status: 'error', message: 'Garden registry is unavailable.' };
    const garden = result.value.find((item) => item.id === gardenId);
    return garden ? { status: 'ready', value: buildDemoObservation(garden) } : { status: 'invalid-source', message: 'Demo garden is not registered.' };
  },
  async loadForecast(gardenId: GardenId, product: ForecastProduct, predictionTime?: string) {
    const result = weatherAdapter.listGardens();
    if (result.status !== 'ready') return { status: 'error', message: 'Garden registry is unavailable.' };
    const garden = result.value.find((item) => item.id === gardenId);
    return garden ? { status: 'ready', value: buildDemoForecast(garden, product, predictionTime) } : { status: 'invalid-source', message: 'Demo garden is not registered.' };
  },
};
