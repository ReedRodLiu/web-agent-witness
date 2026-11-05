/**
 * Planning-only type draft; not the replica runtime or a binary decoder.
 * Source/constraints: fixtures.md and ADR-0009. Runtime validation is required.
 */
export type SourceDateTime = string; // YYYY-MM-DD HH:mm:ss, source timezone preserved
export type AnnualDateTime = string; // MM-DD HH:mm:ss
export type GardenId = number; // Registry id, NOT stationcode
export type NullableNumber = number | null;
export type Scenario = 'normal' | 'empty' | 'error' | 'timeout';
export type GridElement = 'rain' | 'tmax24' | 'tmin24' | '10uv24' | 'rh2ma24';
export type RegionView = 'nanping' | 'wuyishan';

// Wire layer: original casing, keys and envelopes.
export interface ApiEnvelope<T> {
  code: string; // Check success code before decoding data; HTTP 200 is insufficient.
  msg: string;
  requestTime: string;
  responseTime: string;
  costTime: string | number;
  data: T;
}

export interface TableData<Row> {
  pageSize: number;
  totalRecordNum: number;
  totalPageNum: number; // Negative values occur in source; do not rewrite.
  pageNum: number;
  Name: string;
  Rows: readonly Row[];
}

export interface StationRow {
  msSpaceCode: string;
  code: string; // Administrative code, distinct from stationcode.
  address: string;
  Introduction: string;
  Picture: string; // File identifier, not evidence of available photo bytes.
  Lon: string;
  id: GardenId;
  stationname: string;
  type: string;
  Lat: string;
  height: string;
  stationcode: string;
}

export interface ObservationData {
  fieldTypes: readonly string[];
  fieldNames: readonly string[];
  rowCount: number;
  fieldValues: readonly (readonly (string | number | null)[])[];
  attrs: Readonly<Record<string, number>>;
}

export interface SeriesPoint {
  dataCode: string;
  lat: number;
  lon: number;
  levels: string;
  timeSplit: string;
}

export interface HourlyPoint extends SeriesPoint {
  t2m_value: readonly NullableNumber[];
  rain_value: readonly NullableNumber[];
  vis_value: readonly NullableNumber[];
  rh2m_value: readonly NullableNumber[];
  tea_flight_value: readonly NullableNumber[]; // Full code-to-label map unresolved.
  weatherdesc_current_value: readonly (string | null)[];
  '10uv_speed_value': readonly NullableNumber[];
  '10uv_power_value': readonly NullableNumber[];
  '10uv_dir_value': readonly NullableNumber[];
  '10uv_dir_desc_value': readonly (string | null)[];
}

export interface DailyPoint extends SeriesPoint {
  airtemp_max_24h_value: readonly NullableNumber[];
  airtemp_min_24h_value: readonly NullableNumber[];
  tea_hightemp24_value: readonly NullableNumber[];
  tea_drought24_value: readonly NullableNumber[];
  tea_freeze24_value: readonly NullableNumber[];
  tea_rainy24_value: readonly NullableNumber[];
  '10uv24_speed_value': readonly NullableNumber[];
  '10uv24_power_value': readonly NullableNumber[];
  '10uv24_dir_value': readonly NullableNumber[];
  '10uv24_dir_desc_value': readonly (string | null)[];
}

export interface Weather12hPoint extends SeriesPoint {
  weatherdesc_max_12h_value: readonly (string | null)[];
}

export interface PointData<Point extends SeriesPoint> {
  datas: readonly Point[];
  attrs: {
    predictionTime: SourceDateTime;
    timeInterval: string;
    beginTime: SourceDateTime;
    endTime: SourceDateTime;
  };
}

export interface PredictionTimesData {
  NAFP_SURFACE_NP_NC: readonly SourceDateTime[];
}

export interface TeaCalendarRow {
  msSpaceCode: string;
  TeaGrowingPeriod: string;
  EndTime: AnnualDateTime;
  TeaAffair: string;
  WeatherCharacteristics: string;
  Period: string;
  SolarTerms: string;
  BeginTime: AnnualDateTime;
  id: number;
}

export interface RiskGuideRow {
  msSpaceCode: string;
  Disaster: string;
  ProtectionGuide: string; // Untrusted HTML: safe rendering required.
  id: number;
}

export interface BinaryGridFixture {
  elementCode: GridElement;
  file: string; // Approved fixture-relative file, never a raw path or token URL.
  sha256: string;
  format: 'GridInt16';
  sourceTime: SourceDateTime;
  // Parsed geometry, ordering, components and legend require verification.
}

// Domain layer: one missing-value representation, without erasing source emptiness.
export interface TeaGarden {
  id: GardenId;
  name: string;
  stationCode: string;
  location: { lat: number; lon: number };
  heightM: NullableNumber;
  introduction: string;
  pictureId: string | null;
}

export interface Observation {
  stationCode: string;
  sourceTime: SourceDateTime | null;
  temperatureC: NullableNumber;
  humidityPercent: NullableNumber;
  rainfall1hMm: NullableNumber;
  windSpeedMps: NullableNumber;
  windDirectionDeg: NullableNumber;
  windPower: NullableNumber;
}

export interface HourForecast {
  sourceTime: SourceDateTime;
  temperatureC: NullableNumber;
  rainfallMm: NullableNumber;
  humidityPercent: NullableNumber;
  windSpeedMps: NullableNumber;
  windPower: NullableNumber;
  windDirectionDeg: NullableNumber;
  windDirectionText: string | null;
  weather: string | null;
  flightRiskCode: NullableNumber;
  visibilitySourceValue: NullableNumber; // Do not infer a unit from numeric scale.
}

export interface DayForecast {
  sourceTime: SourceDateTime;
  maxTemperatureC: NullableNumber;
  minTemperatureC: NullableNumber;
  windSpeedMps: NullableNumber;
  windPower: NullableNumber;
  windDirectionDeg: NullableNumber;
  windDirectionText: string | null;
  riskCodes: {
    heat: NullableNumber;
    drought: NullableNumber;
    freeze: NullableNumber;
    prolongedRain: NullableNumber;
  };
}

export interface PointForecast {
  // Preserve each product's source time; do not flatten into a fictional common run.
  hourlyPredictionTime: SourceDateTime;
  dailyPredictionTime: SourceDateTime;
  weather12hPredictionTime: SourceDateTime;
  hours: readonly HourForecast[];
  days: readonly DayForecast[];
  weather12h: readonly { sourceTime: SourceDateTime; weather: string | null }[];
}

export type LoadResult<T> =
  | { status: 'ready'; data: T }
  | { status: 'empty' } // Source actually returned an empty result.
  | { status: 'unavailable'; reason: 'not-captured' | 'invalid-source' }
  | { status: 'error'; message: string; code?: string }
  | { status: 'timeout' }; // No fabricated response body; bounded failure for tests.

export interface TeaInfoGateway {
  listStations(): Promise<LoadResult<readonly TeaGarden[]>>;
  getObservation(gardenId: GardenId): Promise<LoadResult<Observation>>;
  getPointForecast(gardenId: GardenId): Promise<LoadResult<PointForecast>>;
  getTeaCalendar(): Promise<LoadResult<readonly TeaCalendarRow[]>>;
  getRiskGuides(): Promise<LoadResult<readonly RiskGuideRow[]>>;
  getGridLayer(element: GridElement): Promise<LoadResult<ArrayBuffer>>;
  // Picking / tea-making index contracts remain unresolved, not invented here.
}

export interface FixtureSource {
  runId: string;
  requestSeq: number | null;
  bodySeq: number | null; // Null for timeout evidence.
  sourceSha256: string | null;
}

export interface FixtureManifestEntry {
  file: string;
  sha256: string;
  source: readonly FixtureSource[];
  origin: 'historical-example' | 'synthetic-scenario';
  transformations: readonly string[];
  transformerVersion: string;
}

export interface RefreshPolicy {
  // Missing evidence is NOT a ten-minute default and NOT proof of no polling.
  status: 'unresolved' | 'verified';
  intervalMs: number | null;
  updateExampleValues: false; // A future live provider is outside this map.
}
