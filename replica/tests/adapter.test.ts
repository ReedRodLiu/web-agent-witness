import { describe, expect, it } from 'vitest';
import { createWeatherAdapter, weatherAdapter } from '../src/adapter';
import { approvedFixtures } from '../src/fixture-index';
import type { FixtureBundle } from '../src/fixture-types';
import type { ForecastProduct, GardenId } from '../src/types';

const order = [79, 77, 76, 75, 74, 73, 62, 59] as const;

type MutableObservationFixture = {
  httpStatus: number;
  body: { code: unknown; data: Record<string, unknown> };
};
type MutableForecastFixture = {
  httpStatus: number;
  body: { code: unknown; data: Record<string, unknown> };
};

function observationFixture(): MutableObservationFixture {
  return structuredClone(approvedFixtures.observations['58722']) as MutableObservationFixture;
}

function adapterWithObservation(fixture: unknown) {
  return createWeatherAdapter({
    ...approvedFixtures,
    observations: { ...approvedFixtures.observations, '58722': fixture },
  } as FixtureBundle);
}

function forecastFixture(): MutableForecastFixture {
  return structuredClone(approvedFixtures.forecasts['79']?.hourly) as MutableForecastFixture;
}

function adapterWithHourlyForecast(fixture: unknown) {
  return createWeatherAdapter({
    ...approvedFixtures,
    forecasts: { ...approvedFixtures.forecasts, '79': { ...approvedFixtures.forecasts['79'], hourly: fixture } },
  } as FixtureBundle);
}

async function statusFor(product: ForecastProduct, gardenId: GardenId) {
  return (await weatherAdapter.loadForecast(gardenId, product)).status;
}

describe('approved fixture adapter', () => {
  it('loads the eight gardens in ticket order and keeps source station mapping and coordinates', () => {
    const result = weatherAdapter.listGardens();
    expect(result.status).toBe('ready');
    if (result.status !== 'ready') return;
    expect(result.value.map((garden) => garden.id)).toEqual(order);
    expect(result.value.map((garden) => garden.stationCode)).toEqual([
      '58722', 'F9236', 'F9272', 'F9271', 'F9290', 'F9265', 'F9271', 'F9273',
    ]);
    expect(result.value.find((garden) => garden.id === 62)).toMatchObject({ longitude: 118, latitude: 27.7167 });
  });

  it('loads provenance-filtered garden copy, the fixed sampled tea stage, guides, and unparsed index metadata', () => {
    const gardens = weatherAdapter.listGardens();
    const content = weatherAdapter.loadFixedContent();
    const indices = weatherAdapter.loadIndexProducts();
    expect(content.status).toBe('ready');
    expect(indices.status).toBe('ready');
    if (gardens.status !== 'ready' || content.status !== 'ready' || indices.status !== 'ready') return;
    expect(content.value.introductions.map((item) => item.id)).toEqual(order);
    expect(content.value.introductions[2]?.stationname.trim()).toBe(gardens.value[2]?.name.trim());
    expect(content.value.teaCalendar).toHaveLength(14);
    expect(content.value.activeTeaStageId).toBe(12);
    expect(content.value.teaCalendar.find((stage) => stage.id === 12)?.TeaGrowingPeriod).toBe('晚秋茶期');
    expect(content.value.riskGuides).toHaveLength(5);
    expect(content.value.riskGuides.every((guide) => !/[<>]/.test(guide.text))).toBe(true);
    expect(indices.value.products).toMatchObject([
      { id: 'picking', status: 'sampled-unparsed', predictionTime: '2026-10-22 20:00:00', validHours: 24 },
      { id: 'making', status: 'sampled-unparsed', predictionTime: '2026-10-22 20:00:00', validHours: 24 },
    ]);
  });

  it('keeps missing and malformed fixed/index fixtures distinct', () => {
    const missing = createWeatherAdapter({ ...approvedFixtures, indexProducts: undefined } as unknown as FixtureBundle);
    expect(missing.loadIndexProducts()).toEqual({ status: 'notcaptured' });
    const badIndex = structuredClone(approvedFixtures.indexProducts) as { products: Array<Record<string, unknown>> };
    badIndex.products[0]!.status = 'decoded';
    const invalid = createWeatherAdapter({ ...approvedFixtures, indexProducts: badIndex } as FixtureBundle);
    expect(invalid.loadIndexProducts().status).toBe('invalid-source');
    const badContent = structuredClone(approvedFixtures.fixedContent) as Record<string, unknown>;
    badContent.extra = 'not approved';
    const invalidContent = createWeatherAdapter({ ...approvedFixtures, fixedContent: badContent } as FixtureBundle);
    expect(invalidContent.loadFixedContent().status).toBe('invalid-source');
  });

  it('returns real observation ready, empty, null, and zero values without coercion', async () => {
    const ready = await weatherAdapter.loadObservation(79);
    expect(ready.status).toBe('ready');
    if (ready.status === 'ready') {
      expect(ready.value.measurements.rain_sum_1h_value).toBe(0);
      expect(ready.value.stationCode).toBe('58722');
    }
    expect((await weatherAdapter.loadObservation(77)).status).toBe('empty');
    expect((await weatherAdapter.loadObservation(74)).status).toBe('empty');
    const nullSample = await weatherAdapter.loadObservation(75);
    expect(nullSample.status).toBe('ready');
    if (nullSample.status === 'ready') {
      expect(nullSample.value.stationCode).toBe('F9271');
      expect(nullSample.value.measurements.airtemp_current_value).toBeNull();
    }
    const sharedStation = await weatherAdapter.loadObservation(62);
    expect(sharedStation).toEqual(nullSample);
  });

  it('loads all point forecast products and preserves their sampled source times and values', async () => {
    for (const gardenId of order) {
      for (const product of ['hourly', 'daily', 'twelve-hour'] as const) {
        expect(await statusFor(product, gardenId)).toBe('ready');
      }
    }
    const aDaily = await weatherAdapter.loadForecast(79, 'daily');
    const dDaily = await weatherAdapter.loadForecast(62, 'daily');
    expect(aDaily.status).toBe('ready');
    expect(dDaily.status).toBe('ready');
    if (aDaily.status === 'ready' && dDaily.status === 'ready') {
      expect(aDaily.value.attributes.predictionTime).not.toBe(dDaily.value.attributes.predictionTime);
    }
    const hourlyD = await weatherAdapter.loadForecast(62, 'hourly');
    expect(hourlyD.status).toBe('ready');
    if (hourlyD.status === 'ready') {
      const visibility = hourlyD.value.points[0]?.vis_value;
      expect(Array.isArray(visibility)).toBe(true);
      expect(visibility).toContain(null);
    }
    const hourlyA = await weatherAdapter.loadForecast(79, 'hourly');
    expect(hourlyA.status).toBe('ready');
    if (hourlyA.status === 'ready') {
      expect(hourlyA.value.points[0]?.rain_value).toContain(0);
    }
  });

  it('loads an hourly request only when its prediction time matches the selected garden fixture', async () => {
    const hourly62 = await weatherAdapter.loadForecast(62, 'hourly');
    const hourly79 = await weatherAdapter.loadForecast(79, 'hourly');
    expect(hourly62.status).toBe('ready');
    expect(hourly79.status).toBe('ready');
    if (hourly62.status !== 'ready' || hourly79.status !== 'ready') return;

    expect(hourly62.value.attributes).toMatchObject({
      predictionTime: '2026-10-22 20:00:00',
      beginTime: '2026-10-23 00:00:00',
    });
    expect(await weatherAdapter.loadForecast(62, 'hourly', hourly62.value.attributes.predictionTime)).toEqual(hourly62);
    expect(await weatherAdapter.loadForecast(62, 'hourly', hourly62.value.attributes.beginTime)).toEqual({ status: 'notcaptured' });
    expect(await weatherAdapter.loadForecast(79, 'hourly', hourly62.value.attributes.predictionTime)).toEqual({ status: 'notcaptured' });

    const empty = forecastFixture();
    empty.body.data.datas = [];
    const emptyAdapter = adapterWithHourlyForecast(empty);
    expect(await emptyAdapter.loadForecast(79, 'hourly', '2026-10-21 08:00:00')).toEqual({ status: 'empty' });
    expect(await emptyAdapter.loadForecast(79, 'hourly', '2026-10-22 20:00:00')).toEqual({ status: 'notcaptured' });
  });

  it('reports a missing fixture as notcaptured without fallback guessing', async () => {
    const result = await weatherAdapter.loadForecast(77, 'weekly' as ForecastProduct);
    expect(result).toEqual({ status: 'notcaptured' });
    expect((await createWeatherAdapter({
      ...approvedFixtures,
      observations: {},
    } as FixtureBundle).loadObservation(79)).status).toBe('notcaptured');
  });

  it('rejects missing fields, invalid types, and non-finite numbers as invalid-source', async () => {
    const missing = observationFixture();
    delete missing.body.data.rowCount;
    expect((await adapterWithObservation(missing).loadObservation(79)).status).toBe('invalid-source');

    const badType = observationFixture();
    const rows = badType.body.data.fieldValues as unknown[][];
    rows[0]![2] = 'not-a-decimal';
    expect((await adapterWithObservation(badType).loadObservation(79)).status).toBe('invalid-source');

    const nonFinite = observationFixture();
    const nonFiniteRows = nonFinite.body.data.fieldValues as unknown[][];
    nonFiniteRows[0]![2] = Number.POSITIVE_INFINITY;
    expect((await adapterWithObservation(nonFinite).loadObservation(79)).status).toBe('invalid-source');

    const wrongStation = observationFixture();
    const wrongStationRows = wrongStation.body.data.fieldValues as unknown[][];
    wrongStationRows[0]![0] = 'F9265';
    expect((await adapterWithObservation(wrongStation).loadObservation(79)).status).toBe('invalid-source');
  });

  it('distinguishes HTTP errors and string business errors from malformed wire types', async () => {
    const httpError = observationFixture();
    httpError.httpStatus = 503;
    expect((await adapterWithObservation(httpError).loadObservation(79)).status).toBe('error');

    const businessError = observationFixture();
    businessError.body.code = 'E1';
    expect((await adapterWithObservation(businessError).loadObservation(79)).status).toBe('error');

    const businessErrorWithoutData = observationFixture();
    businessErrorWithoutData.body.code = 'E2';
    businessErrorWithoutData.body.data = null as unknown as Record<string, unknown>;
    expect((await adapterWithObservation(businessErrorWithoutData).loadObservation(79)).status).toBe('error');

    const numericCode = observationFixture();
    numericCode.body.code = 0;
    expect((await adapterWithObservation(numericCode).loadObservation(79)).status).toBe('invalid-source');
  });

  it('rejects missing forecast fields and non-finite array values', async () => {
    const missing = forecastFixture();
    const missingPoints = missing.body.data.datas as Record<string, unknown>[];
    delete missingPoints[0]!.rain_value;
    expect((await adapterWithHourlyForecast(missing).loadForecast(79, 'hourly')).status).toBe('invalid-source');

    const wrongKind = forecastFixture();
    const wrongKindPoints = wrongKind.body.data.datas as Record<string, unknown>[];
    const wrongKindRain = wrongKindPoints[0]!.rain_value as unknown[];
    wrongKindRain[0] = 'bad';
    expect((await adapterWithHourlyForecast(wrongKind).loadForecast(79, 'hourly')).status).toBe('invalid-source');

    const nonFinite = forecastFixture();
    const points = nonFinite.body.data.datas as Record<string, unknown>[];
    const rain = points[0]!.rain_value as unknown[];
    rain[0] = Number.NaN;
    expect((await adapterWithHourlyForecast(nonFinite).loadForecast(79, 'hourly')).status).toBe('invalid-source');

    const wrongGardenCoordinates = forecastFixture();
    const coordinatePoints = wrongGardenCoordinates.body.data.datas as Record<string, unknown>[];
    coordinatePoints[0]!.lon = 1;
    expect((await adapterWithHourlyForecast(wrongGardenCoordinates).loadForecast(79, 'hourly')).status).toBe('invalid-source');

    const empty = forecastFixture();
    empty.body.data.datas = [];
    expect((await adapterWithHourlyForecast(empty).loadForecast(79, 'hourly')).status).toBe('empty');
  });

});
