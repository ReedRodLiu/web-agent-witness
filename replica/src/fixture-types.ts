import type { ForecastProduct } from './types';

export interface FixtureBundle {
  registry: unknown;
  observations: Readonly<Record<string, unknown>>;
  forecasts: Readonly<Record<string, Partial<Record<ForecastProduct, unknown>>>>;
  fixedContent: unknown;
  indexProducts: unknown;
}
