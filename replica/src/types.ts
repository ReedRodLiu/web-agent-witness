export const GARDEN_ORDER = [79, 77, 76, 75, 74, 73, 62, 59] as const;
export type GardenId = (typeof GARDEN_ORDER)[number];


export const WEATHER_GRID_PRODUCTS = ['rain', 'tmax24', 'tmin24', '10uv24', 'rh2ma24'] as const;
export type WeatherGridProduct = (typeof WEATHER_GRID_PRODUCTS)[number];
export type MapRegion = 'nanping' | 'wuyishan';
export type TeaIndexProduct = 'picking' | 'making';
export type WeatherDataMode = 'source' | 'demo';

export interface MapTimeSelection {
  originTime: string;
  validTime: string;
}

export const FORECAST_PRODUCTS = ['hourly', 'daily', 'twelve-hour'] as const;
export type ForecastProduct = (typeof FORECAST_PRODUCTS)[number];

export interface Garden {
  id: GardenId;
  name: string;
  stationCode: string;
  longitude: number;
  latitude: number;
}

export const OBSERVATION_FIELDS = [
  'stationCode',
  'airtemp_current_happenTime',
  'airtemp_current_value',
  'rh_current_happenTime',
  'rh_current_value',
  'vis_min_1h_beginTime',
  'vis_min_1h_endTime',
  'vis_min_1h_happenTime',
  'vis_min_1h_value',
  'wind_current_happenTime',
  'wind_current_dir_value',
  'wind_current_speed_value',
  'wind_current_power_value',
  'rain_sum_1h_beginTime',
  'rain_sum_1h_endTime',
  'rain_sum_1h_value',
] as const;
export type ObservationField = (typeof OBSERVATION_FIELDS)[number];
export type ObservationValue = string | number | null;

export interface Observation {
  stationCode: string;
  measurements: Readonly<Record<ObservationField, ObservationValue>>;
  attributes?: Readonly<Record<string, number>>;
}

export interface ForecastAttributes {
  predictionTime: string;
  timeInterval: string;
  beginTime: string;
  endTime: string;
}

export type ForecastValue = string | number | null | readonly (string | number | null)[];
export interface ForecastPoint {
  readonly [field: string]: ForecastValue;
}

export interface Forecast {
  attributes: ForecastAttributes;
  points: readonly ForecastPoint[];
}

export interface GardenIntroduction {
  id: GardenId;
  stationname: string;
  text: string;
}

export interface TeaCalendarStage {
  id: number;
  TeaGrowingPeriod: string;
  EndTime: string;
  TeaAffair: string;
  WeatherCharacteristics: string;
  Period: string;
  SolarTerms: string;
  BeginTime: string;
}

export interface RiskGuide {
  id: number;
  disaster: string;
  text: string;
}

export interface FixedContent {
  introductions: readonly GardenIntroduction[];
  teaCalendar: readonly TeaCalendarStage[];
  activeTeaStageId: number;
  riskGuides: readonly RiskGuide[];
}

export interface IndexProduct {
  id: 'picking' | 'making';
  label: string;
  status: 'sampled-unparsed';
  predictionTime: string;
  validHours: 24;
}

export interface IndexProducts {
  products: readonly IndexProduct[];
}

export type DataResult<T> =
  | { status: 'ready'; value: T }
  | { status: 'empty' }
  | { status: 'notcaptured' }
  | { status: 'invalid-source'; message: string }
  | { status: 'error'; message: string }
  | { status: 'timeout' };

export type PanelResult<T> = DataResult<T> | { status: 'loading' };
