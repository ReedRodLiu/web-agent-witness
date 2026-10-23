import { describe, expect, it } from 'vitest';
import { weatherAdapter } from '../src/adapter';
import { buildFiveDayRows, buildHourlyRows, buildTwelveHourWeatherSlots, sourceTimeKey } from '../src/forecast-view-model';
import type { Forecast, ForecastValue, GardenId } from '../src/types';

const gardens = [79, 77, 76, 75, 74, 73, 62, 59] as const;
function values(forecast: Forecast, field: string): readonly ForecastValue[] {
  const value = forecast.points[0]?.[field];
  if (!Array.isArray(value)) throw new Error(`Missing source array: ${field}`);
  return value;
}

function addHours(value: string, hours: number): string {
  const [date, time] = value.split(' ');
  if (!date || !time) throw new Error('Invalid source time.');
  const [yearText, monthText, dayText] = date.split('-');
  const [hourText, minuteText, secondText] = time.split(':');
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  const shifted = new Date(Date.UTC(year, month - 1, day, hour + hours, minute, second));
  const pad = (number: number) => String(number).padStart(2, '0');
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())} ${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(shifted.getUTCSeconds())}`;
}

describe('forecast source-time view models', () => {
  it('maps every rendered hourly and daily slot to the exact source index and beginTime', async () => {
    for (const gardenId of gardens) {
      const [hourlyResult, dailyResult, twelveResult] = await Promise.all([
        weatherAdapter.loadForecast(gardenId, 'hourly'),
        weatherAdapter.loadForecast(gardenId, 'daily'),
        weatherAdapter.loadForecast(gardenId, 'twelve-hour'),
      ]);
      expect(hourlyResult.status, `${gardenId} hourly`).toBe('ready');
      expect(dailyResult.status, `${gardenId} daily`).toBe('ready');
      expect(twelveResult.status, `${gardenId} twelve-hour`).toBe('ready');
      if (hourlyResult.status !== 'ready' || dailyResult.status !== 'ready' || twelveResult.status !== 'ready') continue;

      const hours = buildHourlyRows(hourlyResult.value);
      const days = buildFiveDayRows(dailyResult.value);
      const weather = buildTwelveHourWeatherSlots(dailyResult.value, twelveResult.value);
      expect(hours.status, `${gardenId} hourly rows`).toBe('ready');
      expect(days.status, `${gardenId} daily rows`).toBe('ready');
      expect(weather.status, `${gardenId} half-day rows`).toBe('ready');
      if (hours.status !== 'ready' || days.status !== 'ready' || weather.status !== 'ready') continue;

      const hourlyBegin = hourlyResult.value.attributes.beginTime;
      expect(hours.value).toHaveLength(24);
      expect(hours.value[0]).toMatchObject({
        sourceIndex: 0,
        sourceTime: hourlyBegin,
        temperature: values(hourlyResult.value, 't2m_value')[0],
        humidity: values(hourlyResult.value, 'rh2m_value')[0],
        weather: values(hourlyResult.value, 'weatherdesc_current_value')[0],
        windPower: values(hourlyResult.value, '10uv_power_value')[0],
        teaFlight: values(hourlyResult.value, 'tea_flight_value')[0],
      });
      expect(hours.value[23]?.sourceTime).toBe(addHours(hourlyBegin, 23));
      const sourceFlightValues = values(hourlyResult.value, 'tea_flight_value');
      const riskLabel = (value: ForecastValue) => value === null ? '—' : value === 1 ? '较高' : value === 2 ? '高' : value === 3 ? '很高' : '无';
      expect(hours.value.map((row) => row.teaFlightRisk)).toEqual(sourceFlightValues.map(riskLabel));
      expect(sourceTimeKey(hourlyResult.value)).toBe(sourceTimeKey({ ...hourlyResult.value, points: [...hourlyResult.value.points] }));

      const dailyBegin = dailyResult.value.attributes.beginTime;
      expect(days.value).toHaveLength(5);
      expect(days.value[0]).toMatchObject({
        sourceIndex: 0,
        sourceTime: dailyBegin,
        minTemperature: values(dailyResult.value, 'airtemp_min_24h_value')[0],
        maxTemperature: values(dailyResult.value, 'airtemp_max_24h_value')[0],
        windSpeed: values(dailyResult.value, '10uv24_speed_value')[0],
        windPower: values(dailyResult.value, '10uv24_power_value')[0],
      });
      expect(weather.value[0]).toMatchObject({ sourceIndex: 0, sourceTime: dailyBegin, label: expect.stringContaining(String(values(twelveResult.value, 'weatherdesc_max_12h_value')[0])) });
      expect(weather.value[1]?.sourceTime).toBe(addHours(dailyBegin, 12));
      expect(weather.value[9]?.sourceTime).toBe(addHours(dailyBegin, 108));
    }
  });

  it('keeps daily risks available when the separate twelve-hour source cannot be aligned', async () => {
    const [daily, twelve] = await Promise.all([
      weatherAdapter.loadForecast(79, 'daily'),
      weatherAdapter.loadForecast(79, 'twelve-hour'),
    ]);
    if (daily.status !== 'ready' || twelve.status !== 'ready') throw new Error('Approved samples did not load.');
    const riskRows = buildFiveDayRows(daily.value);
    expect(riskRows.status).toBe('ready');
    const badTwelve: Forecast = {
      ...twelve.value,
      attributes: { ...twelve.value.attributes, beginTime: addHours(twelve.value.attributes.beginTime, 12) },
    };
    expect(buildTwelveHourWeatherSlots(daily.value, badTwelve).status).toBe('invalid-source');
    if (riskRows.status === 'ready') expect(riskRows.value[0]?.risks).toHaveLength(4);
  });

  it('uses each garden source start, including the distinct 79/62 sample windows', async () => {
    const [garden79, garden62] = await Promise.all([
      weatherAdapter.loadForecast(79, 'daily'),
      weatherAdapter.loadForecast(62, 'daily'),
    ]);
    if (garden79.status !== 'ready' || garden62.status !== 'ready') throw new Error('Approved garden samples did not load.');
    const rows79 = buildFiveDayRows(garden79.value);
    const rows62 = buildFiveDayRows(garden62.value);
    expect(rows79.status).toBe('ready');
    expect(rows62.status).toBe('ready');
    if (rows79.status === 'ready' && rows62.status === 'ready') {
      expect(rows79.value[0]?.sourceTime).toBe('2026-10-20 08:00:00');
      expect(rows62.value[0]?.sourceTime).toBe('2026-10-22 08:00:00');
    }
  });
});
