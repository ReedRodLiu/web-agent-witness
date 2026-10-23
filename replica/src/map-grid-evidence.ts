import manifest from '../fixtures/grid-samples/manifest.json';
import palettes from '../fixtures/grid-samples/palettes.json';
import type { TeaIndexProduct, WeatherGridProduct } from './types';

export interface GridWindow {
  start: string;
  end: string;
}

export interface GridSampleEvidence {
  label: string;
  unit: string;
  originTime: string;
  validWindow: GridWindow | null;
  requestedWindow: GridWindow | null;
  timeStatus: string;
  metadataBodySeq: number;
  metadataSHA256: string;
  metadataBytes: number;
  gridBodySeq: number;
  sourceRun: string;
  sourceFile: string;
  sourceSHA256: string;
  sourceBytes: number;
  outputFile: string;
  outputSHA256: string;
  outputBytes: number;
  transformation: 'identity-byte-copy';
  timeEvidence?: {
    sourceRun?: string;
    screenshot: string;
    screenshotSHA256: string;
    visibleLabel: string;
  };
}

export interface IndexSampleEvidence extends Omit<GridSampleEvidence, 'unit' | 'validWindow'> {
  validHours: 24;
  validWindow: GridWindow | null;
}

export const mapGridSamples = manifest.weatherProducts as Record<WeatherGridProduct, GridSampleEvidence>;
export const teaIndexSamples = manifest.indexProducts as Record<TeaIndexProduct, IndexSampleEvidence>;
export const mapPalettes = palettes;
