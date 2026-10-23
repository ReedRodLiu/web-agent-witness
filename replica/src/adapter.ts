import { approvedFixtures } from './fixture-index';
import type { FixtureBundle } from './fixture-types';
import {
  FORECAST_PRODUCTS,
  GARDEN_ORDER,
  OBSERVATION_FIELDS,
  type DataResult,
  type Forecast,
  type ForecastAttributes,
  type ForecastPoint,
  type ForecastProduct,
  type FixedContent,
  type Garden,
  type GardenId,
  type IndexProducts,
  type Observation,
  type ObservationField,
  type ObservationValue,
} from './types';

const ENVELOPE_KEYS = ['code', 'msg', 'requestTime', 'responseTime', 'costTime', 'data'] as const;
const REGISTRY_FIELDS = ['id', 'stationname', 'stationcode', 'Lon', 'Lat'] as const;
const OBSERVATION_TYPES = [
  'String', 'DateTime', 'Decimal', 'DateTime', 'Decimal', 'DateTime',
  'DateTime', 'DateTime', 'Decimal', 'DateTime', 'Decimal', 'Decimal',
  'Decimal', 'DateTime', 'DateTime', 'Decimal',
] as const;
const OBSERVATION_ATTRIBUTES = [
  'airtemp_current_percent', 'airtemp_current_count', 'rh_current_count',
  'wind_current_count', 'rh_current_percent', 'wind_current_percent',
] as const;
const FORECAST_FIELDS: Record<ForecastProduct, readonly string[]> = {
  hourly: [
    '10uv_power_value', 'tea_flight_value', '10uv_dir_value', 'timeSplit', 'lon',
    'dataCode', 't2m_value', 'vis_value', 'rh2m_value', '10uv_speed_value',
    '10uv_dir_desc_value', 'rain_value', 'weatherdesc_current_value', 'lat', 'levels',
  ],
  daily: [
    '10uv24_speed_value', '10uv24_dir_desc_value', 'timeSplit', 'lon',
    'airtemp_max_24h_value', 'dataCode', 'tea_rainy24_value', '10uv24_power_value',
    'tea_hightemp24_value', 'tea_drought24_value', 'tea_freeze24_value',
    '10uv24_dir_value', 'lat', 'levels', 'airtemp_min_24h_value',
  ],
  'twelve-hour': [
    'weatherdesc_max_12h_value', 'timeSplit', 'lon', 'dataCode', 'lat', 'levels',
  ],
};
const FORECAST_ARRAY_TYPES: Record<ForecastProduct, Readonly<Record<string, 'string' | 'number-or-null'>>> = {
  hourly: {
    '10uv_power_value': 'number-or-null', 'tea_flight_value': 'number-or-null', '10uv_dir_value': 'number-or-null',
    't2m_value': 'number-or-null', 'vis_value': 'number-or-null', 'rh2m_value': 'number-or-null',
    '10uv_speed_value': 'number-or-null', '10uv_dir_desc_value': 'string', 'rain_value': 'number-or-null',
    'weatherdesc_current_value': 'string',
  },
  daily: {
    '10uv24_speed_value': 'number-or-null', '10uv24_dir_desc_value': 'string',
    'airtemp_max_24h_value': 'number-or-null', 'tea_rainy24_value': 'number-or-null',
    '10uv24_power_value': 'number-or-null', 'tea_hightemp24_value': 'number-or-null',
    'tea_drought24_value': 'number-or-null', 'tea_freeze24_value': 'number-or-null',
    '10uv24_dir_value': 'number-or-null', 'airtemp_min_24h_value': 'number-or-null',
  },
  'twelve-hour': { 'weatherdesc_max_12h_value': 'string' },
};
const ARRAY_LENGTH: Record<ForecastProduct, number> = { hourly: 24, daily: 5, 'twelve-hour': 10 };

export interface WeatherAdapter {
  listGardens(): DataResult<readonly Garden[]>;
  loadFixedContent(): DataResult<FixedContent>;
  loadIndexProducts(): DataResult<IndexProducts>;
  loadObservation(gardenId: GardenId): Promise<DataResult<Observation>>;
  loadForecast(gardenId: GardenId, product: ForecastProduct, predictionTime?: string): Promise<DataResult<Forecast>>;
}

type UnknownRecord = Record<string, unknown>;
type ParseFailure = { status: 'invalid-source' | 'error'; message: string };
type ParsedEnvelope = { status: 'ready'; body: UnknownRecord } | ParseFailure;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasExactKeys(value: UnknownRecord, expected: readonly string[]): boolean {
  const keys = Object.keys(value).sort();
  const sortedExpected = [...expected].sort();
  return keys.length === sortedExpected.length && keys.every((key, index) => key === sortedExpected[index]);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function invalidSource(message: string): { status: 'invalid-source'; message: string } {
  return { status: 'invalid-source', message };
}

function parseEnvelope(fixture: unknown): ParsedEnvelope {
  if (!isRecord(fixture) || !hasExactKeys(fixture, ['httpStatus', 'body'])) {
    return invalidSource('Fixture wrapper does not match the approved shape.');
  }
  if (!isFiniteNumber(fixture.httpStatus) || !Number.isInteger(fixture.httpStatus)) {
    return invalidSource('Fixture HTTP status is invalid.');
  }
  if (fixture.httpStatus !== 200) return { status: 'error', message: `HTTP ${fixture.httpStatus} 响应失败。` };
  if (!isRecord(fixture.body) || !hasExactKeys(fixture.body, ENVELOPE_KEYS)) {
    return invalidSource('Source envelope does not match the known wire shape.');
  }
  const body = fixture.body;
  if (
    typeof body.code !== 'string'
    || typeof body.msg !== 'string'
    || typeof body.requestTime !== 'string'
    || typeof body.responseTime !== 'string'
    || typeof body.costTime !== 'string'
  ) {
    return invalidSource('Source envelope contains a field with an invalid type.');
  }
  if (body.code !== '0') return { status: 'error', message: `业务接口返回代码 ${body.code}。` };
  if (!isRecord(body.data)) return invalidSource('Successful source envelope data is invalid.');
  return { status: 'ready', body };
}

function isSourceTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) return false;
  const [date, time] = value.split(' ');
  if (!date || !time) return false;
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute, second] = time.split(':').map(Number);
  const parsed = new Date(Date.UTC(year ?? 0, (month ?? 0) - 1, day ?? 0, hour ?? -1, minute ?? -1, second ?? -1));
  return parsed.getUTCFullYear() === year
    && parsed.getUTCMonth() === (month ?? 0) - 1
    && parsed.getUTCDate() === day
    && parsed.getUTCHours() === hour
    && parsed.getUTCMinutes() === minute
    && parsed.getUTCSeconds() === second;
}

function parseFixedContent(fixture: unknown): DataResult<FixedContent> {
  if (!isRecord(fixture) || !hasExactKeys(fixture, ['introductions', 'teaCalendar', 'activeTeaStageId', 'riskGuides'])) {
    return invalidSource('Fixed content does not match the approved shape.');
  }
  if (!Array.isArray(fixture.introductions) || fixture.introductions.length !== GARDEN_ORDER.length) {
    return invalidSource('Garden introductions are incomplete.');
  }
  const introductions: FixedContent['introductions'][number][] = [];
  for (const [index, item] of fixture.introductions.entries()) {
    if (!isRecord(item) || !hasExactKeys(item, ['id', 'stationname', 'text'])) {
      return invalidSource('Garden introduction fields are invalid.');
    }
    const expectedId = GARDEN_ORDER[index];
    if (expectedId === undefined || item.id !== expectedId || typeof item.stationname !== 'string' || !item.stationname.trim()
      || typeof item.text !== 'string' || !item.text.trim()) {
      return invalidSource('Garden introduction values are invalid.');
    }
    introductions.push({ id: expectedId, stationname: item.stationname, text: item.text });
  }
  const calendarFields = ['id', 'TeaGrowingPeriod', 'EndTime', 'TeaAffair', 'WeatherCharacteristics', 'Period', 'SolarTerms', 'BeginTime'];
  if (!Array.isArray(fixture.teaCalendar) || fixture.teaCalendar.length !== 14) {
    return invalidSource('Tea calendar is incomplete.');
  }
  const teaCalendar: FixedContent['teaCalendar'][number][] = [];
  for (const [index, item] of fixture.teaCalendar.entries()) {
    if (!isRecord(item) || !hasExactKeys(item, calendarFields) || item.id !== 14 - index
      || calendarFields.slice(1).some((field) => typeof item[field] !== 'string')) {
      return invalidSource('Tea calendar row is invalid.');
    }
    teaCalendar.push(item as unknown as FixedContent['teaCalendar'][number]);
  }
  const guideOrder = [6, 5, 3, 2, 1] as const;
  if (!Array.isArray(fixture.riskGuides) || fixture.riskGuides.length !== guideOrder.length) {
    return invalidSource('Risk guide is incomplete.');
  }
  const riskGuides: FixedContent['riskGuides'][number][] = [];
  for (const [index, item] of fixture.riskGuides.entries()) {
    if (!isRecord(item) || !hasExactKeys(item, ['id', 'disaster', 'text']) || item.id !== guideOrder[index]
      || typeof item.disaster !== 'string' || typeof item.text !== 'string'
      || /[<>]/.test(item.text) || !item.text.trim()) {
      return invalidSource('Risk guide contains invalid or non-text content.');
    }
    riskGuides.push({ id: item.id as number, disaster: item.disaster, text: item.text });
  }
  if (fixture.activeTeaStageId !== 12 || !teaCalendar.some((stage) => stage.id === fixture.activeTeaStageId)) {
    return invalidSource('Fixed tea-calendar display state is invalid.');
  }
  return { status: 'ready', value: { introductions, teaCalendar, activeTeaStageId: 12, riskGuides } };
}

function parseIndexProducts(fixture: unknown): DataResult<IndexProducts> {
  if (!isRecord(fixture) || !hasExactKeys(fixture, ['products']) || !Array.isArray(fixture.products) || fixture.products.length !== 2) {
    return invalidSource('Index product metadata does not match the approved shape.');
  }
  const expected = [
    { id: 'picking', label: '采摘指数' },
    { id: 'making', label: '制茶指数' },
  ] as const;
  const products: IndexProducts['products'][number][] = [];
  for (const [index, item] of fixture.products.entries()) {
    const contract = expected[index];
    if (!contract || !isRecord(item) || !hasExactKeys(item, ['id', 'label', 'status', 'predictionTime', 'validHours'])
      || item.id !== contract.id || item.label !== contract.label || item.status !== 'sampled-unparsed'
      || !isSourceTimestamp(item.predictionTime) || item.validHours !== 24) {
      return invalidSource('Index product metadata is invalid.');
    }
    products.push(item as unknown as IndexProducts['products'][number]);
  }
  return { status: 'ready', value: { products } };
}

function parseGardens(fixture: unknown): DataResult<readonly Garden[]> {
  const envelope = parseEnvelope(fixture);
  if (envelope.status !== 'ready') return envelope;
  const data = envelope.body.data;
  if (!isRecord(data) || !hasExactKeys(data, ['Rows']) || !Array.isArray(data.Rows)) {
    return invalidSource('Garden registry does not match the known wire shape.');
  }
  if (data.Rows.length !== GARDEN_ORDER.length) return invalidSource('Garden registry row count is invalid.');
  const gardens: Garden[] = [];
  for (const [index, row] of data.Rows.entries()) {
    if (!isRecord(row) || !hasExactKeys(row, REGISTRY_FIELDS)) return invalidSource('Garden row fields are invalid.');
    const expectedId = GARDEN_ORDER[index];
    if (expectedId === undefined) return invalidSource('Garden order is invalid.');
    if (
      row.id !== expectedId
      || typeof row.stationname !== 'string'
      || row.stationname.length === 0
      || typeof row.stationcode !== 'string'
      || row.stationcode.length === 0
      || typeof row.Lon !== 'string'
      || typeof row.Lat !== 'string'
    ) return invalidSource('Garden registry values are invalid.');
    const longitude = Number(row.Lon);
    const latitude = Number(row.Lat);
    if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return invalidSource('Garden coordinates are invalid.');
    gardens.push({
      id: expectedId,
      name: row.stationname,
      stationCode: row.stationcode,
      longitude,
      latitude,
    });
  }
  return { status: 'ready', value: gardens };
}

function validObservationValue(value: unknown, fieldIndex: number): value is ObservationValue {
  const fieldType = OBSERVATION_TYPES[fieldIndex];
  if (fieldType === 'String') return typeof value === 'string';
  if (fieldType === 'DateTime') return typeof value === 'string' || value === null;
  return isFiniteNumber(value) || value === null;
}

function parseObservation(fixture: unknown): DataResult<Observation> {
  const envelope = parseEnvelope(fixture);
  if (envelope.status !== 'ready') return envelope;
  const data = envelope.body.data;
  if (!isRecord(data) || (!hasExactKeys(data, ['fieldNames', 'fieldTypes', 'fieldValues', 'rowCount']) && !hasExactKeys(data, ['attrs', 'fieldNames', 'fieldTypes', 'fieldValues', 'rowCount']))) {
    return invalidSource('Observation data does not match the known wire shape.');
  }
  if (
    !Array.isArray(data.fieldNames)
    || data.fieldNames.length !== OBSERVATION_FIELDS.length
    || data.fieldNames.some((field, index) => field !== OBSERVATION_FIELDS[index])
    || !Array.isArray(data.fieldTypes)
    || data.fieldTypes.length !== OBSERVATION_TYPES.length
    || data.fieldTypes.some((fieldType, index) => fieldType !== OBSERVATION_TYPES[index])
    || !Array.isArray(data.fieldValues)
    || !Number.isInteger(data.rowCount)
    || data.rowCount !== data.fieldValues.length
    || data.rowCount < 0
    || data.rowCount > 1
  ) return invalidSource('Observation rows or columns are invalid.');
  const attrs = data.attrs;
  let attributes: Record<string, number> | undefined;
  if (attrs !== undefined) {
    if (!isRecord(attrs) || Object.keys(attrs).some((key) => !OBSERVATION_ATTRIBUTES.includes(key as (typeof OBSERVATION_ATTRIBUTES)[number]))) {
      return invalidSource('Observation attributes contain an unknown field.');
    }
    attributes = {};
    for (const [key, value] of Object.entries(attrs)) {
      if (!isFiniteNumber(value)) return invalidSource('Observation attributes contain an invalid value.');
      attributes[key] = value;
    }
  }
  if (data.rowCount === 0) return { status: 'empty' };
  const row = data.fieldValues[0];
  if (!Array.isArray(row) || row.length !== OBSERVATION_FIELDS.length || row.some((value, index) => !validObservationValue(value, index))) {
    return invalidSource('Observation values do not match their declared types.');
  }
  if (typeof row[0] !== 'string') return invalidSource('Observation station code is invalid.');
  const measurements = Object.fromEntries(OBSERVATION_FIELDS.map((field, index) => [field, row[index]])) as Record<ObservationField, ObservationValue>;
  const observation: Observation = { stationCode: row[0], measurements };
  if (attributes !== undefined) observation.attributes = attributes;
  return { status: 'ready', value: observation };
}

function parseForecast(fixture: unknown, product: ForecastProduct, garden: Garden, requestedPredictionTime?: string): DataResult<Forecast> {
  const envelope = parseEnvelope(fixture);
  if (envelope.status !== 'ready') return envelope;
  const data = envelope.body.data;
  if (!isRecord(data) || !hasExactKeys(data, ['attrs', 'datas']) || !isRecord(data.attrs) || !Array.isArray(data.datas)) {
    return invalidSource('Forecast data does not match the known wire shape.');
  }
  const attrs = data.attrs;
  if (
    !hasExactKeys(attrs, ['predictionTime', 'timeInterval', 'beginTime', 'endTime'])
    || ['predictionTime', 'timeInterval', 'beginTime', 'endTime'].some((key) => typeof attrs[key] !== 'string')
  ) return invalidSource('Forecast attributes are invalid.');
  const predictionTimeMatches = requestedPredictionTime === undefined || attrs.predictionTime === requestedPredictionTime;
  if (data.datas.length === 0) return predictionTimeMatches ? { status: 'empty' } : { status: 'notcaptured' };
  if (data.datas.length !== 1) return invalidSource('Forecast point count is invalid.');
  const point = data.datas[0];
  const fields = FORECAST_FIELDS[product];
  if (!isRecord(point) || !hasExactKeys(point, fields)) return invalidSource('Forecast point fields are invalid.');
  if (
    typeof point.timeSplit !== 'string'
    || typeof point.levels !== 'string'
    || typeof point.dataCode !== 'string'
    || !isFiniteNumber(point.lon)
    || !isFiniteNumber(point.lat)
    || point.lon !== garden.longitude
    || point.lat !== garden.latitude
  ) return invalidSource('Forecast point metadata or garden coordinates are invalid.');
  const arrayTypes = FORECAST_ARRAY_TYPES[product];
  const expectedArrayFields = fields.filter((field) => !['timeSplit', 'levels', 'dataCode', 'lon', 'lat'].includes(field));
  if (
    expectedArrayFields.length !== Object.keys(arrayTypes).length
    || expectedArrayFields.some((field) => !Object.hasOwn(arrayTypes, field))
  ) return invalidSource('Forecast field type contract is incomplete.');
  for (const [field, kind] of Object.entries(arrayTypes)) {
    const values = point[field];
    if (!Array.isArray(values) || values.length !== ARRAY_LENGTH[product]) {
      return invalidSource('Forecast value array length is invalid.');
    }
    if (values.some((value) => kind === 'string' ? typeof value !== 'string' : value !== null && !isFiniteNumber(value))) {
      return invalidSource('Forecast value array contains an invalid field type.');
    }
  }
  const value: Forecast = {
    attributes: attrs as unknown as ForecastAttributes,
    points: [point as unknown as ForecastPoint],
  };
  return predictionTimeMatches ? { status: 'ready', value } : { status: 'notcaptured' };
}

export function createWeatherAdapter(fixtures: FixtureBundle = approvedFixtures as FixtureBundle): WeatherAdapter {
  return {
    listGardens: () => parseGardens(fixtures.registry),
    loadFixedContent: () => fixtures.fixedContent === undefined ? { status: 'notcaptured' } : parseFixedContent(fixtures.fixedContent),
    loadIndexProducts: () => fixtures.indexProducts === undefined ? { status: 'notcaptured' } : parseIndexProducts(fixtures.indexProducts),
    loadObservation: async (gardenId) => {
      const gardens = parseGardens(fixtures.registry);
      if (gardens.status !== 'ready') return gardens;
      const garden = gardens.value.find((candidate) => candidate.id === gardenId);
      if (!garden) return { status: 'notcaptured' };
      const fixture = fixtures.observations[garden.stationCode];
      if (fixture === undefined) return { status: 'notcaptured' };
      const result = parseObservation(fixture);
      if (result.status === 'ready' && result.value.stationCode !== garden.stationCode) {
        return invalidSource('Observation belongs to a different garden station.');
      }
      return result;
    },
    loadForecast: async (gardenId, product, predictionTime) => {
      if (!FORECAST_PRODUCTS.includes(product)) return { status: 'notcaptured' };
      const gardens = parseGardens(fixtures.registry);
      if (gardens.status !== 'ready') return gardens;
      const garden = gardens.value.find((candidate) => candidate.id === gardenId);
      if (!garden) return { status: 'notcaptured' };
      const fixture = fixtures.forecasts[String(gardenId)]?.[product];
      if (fixture === undefined) return { status: 'notcaptured' };
      return parseForecast(fixture, product, garden, predictionTime);
    },
  };
}

export const weatherAdapter = createWeatherAdapter();
