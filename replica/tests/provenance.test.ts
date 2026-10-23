import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { describe, expect, it } from 'vitest';
import manifest from '../fixtures/manifest.json';

interface FixtureRecord {
  kind: 'registry' | 'observation' | 'forecast';
  file: string;
  runId: string;
  requestSeq: number;
  responseSeq: number;
  bodySeq: number;
  sourceBody: string;
  sourceBodySha256: string;
  outputSha256: string;
  stationCode?: string;
  gardenId?: number;
  product?: string;
  sharedSourceRefs?: { runId: string; requestSeq: number; responseSeq: number; bodySeq: number; sourceBody: string; sourceBodySha256: string }[];
}

const records = (manifest as { fixtures: FixtureRecord[] }).fixtures;

describe('approved fixture provenance', () => {
  it('accounts for one registry, seven unique station samples, and 24 point forecasts', () => {
    expect(records).toHaveLength(32);
    expect(records.filter((record) => record.kind === 'registry')).toHaveLength(1);
    expect(records.filter((record) => record.kind === 'observation')).toHaveLength(7);
    expect(records.filter((record) => record.kind === 'forecast')).toHaveLength(24);
    const shared = records.find((record) => record.kind === 'observation' && record.stationCode === 'F9271');
    expect(shared?.sharedSourceRefs?.map((ref) => [ref.requestSeq, ref.responseSeq, ref.bodySeq])).toEqual([
      [249, 253, 254], [320, 324, 325],
    ]);
    expect(records.filter((record) => record.kind === 'forecast' && record.gardenId === 62).every((record) => record.runId === 'run-2026-10-22T162213-4d46')).toBe(true);
  });

  it('recomputes every output hash and keeps provenance paths relative', () => {
    for (const record of records) {
      expect(isAbsolute(record.file)).toBe(false);
      expect(record.file.split('/').includes('..')).toBe(false);
      expect(isAbsolute(record.sourceBody)).toBe(false);
      expect(record.sourceBody.split('/').includes('..')).toBe(false);
      const bytes = readFileSync(new URL(`../fixtures/${record.file}`, import.meta.url));
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(record.outputSha256);
      const fixture = JSON.parse(bytes.toString('utf8')) as { httpStatus: number };
      expect(fixture.httpStatus).toBe(200);
      expect((fixture as { body?: { code?: unknown } }).body?.code).toBe('0');
    }
  });
});

interface GridSampleRecord {
  outputFile: string;
  sourceSHA256: string;
  sourceBytes: number;
  outputSHA256: string;
  outputBytes: number;
  transformation: 'identity-byte-copy';
  validWindow: { start: string; end: string } | null;
  requestedWindow: { start: string; end: string } | null;
  timeStatus: string;
  timeEvidence?: { visibleLabel: string };
}

interface GridSampleManifest {
  weatherProducts: Record<string, GridSampleRecord>;
  indexProducts: Record<string, GridSampleRecord>;
}

const readText = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const readJson = <T>(path: string): T => JSON.parse(readText(path)) as T;

interface FixedContentManifest {
  outputs: Record<string, string>;
}

interface FixedContent {
  introductions: Array<{ id: number }>;
  teaCalendar: Array<{ id: number }>;
  activeTeaStageId: number;
  riskGuides: Array<{ text: string }>;
}

describe('additive approved map-grid samples', () => {
  it('verifies seven identity-copied response payloads without altering the original 32 fixtures', () => {
    const samples = readJson<GridSampleManifest>('../fixtures/grid-samples/manifest.json');
    expect(Object.keys(samples.weatherProducts)).toHaveLength(5);
    expect(Object.keys(samples.indexProducts)).toHaveLength(2);
    const allSamples = [...Object.values(samples.weatherProducts), ...Object.values(samples.indexProducts)];
    expect(allSamples).toHaveLength(7);
    for (const sample of allSamples) {
      expect(sample.transformation).toBe('identity-byte-copy');
      expect(sample.outputBytes).toBe(sample.sourceBytes);
      expect(sample.outputSHA256).toBe(sample.sourceSHA256);
      const bytes = readFileSync(new URL(`../fixtures/grid-samples/${sample.outputFile}`, import.meta.url));
      expect(bytes.byteLength).toBe(sample.sourceBytes);
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(sample.sourceSHA256);
    }
    expect(samples.weatherProducts.rain?.requestedWindow).toBeNull();
    expect(samples.weatherProducts.rh2ma24?.validWindow).toEqual({ start: '2026-10-21 08:00:00', end: '2026-10-22 08:00:00' });
    for (const product of ['tmax24', 'tmin24', '10uv24']) {
      expect(samples.weatherProducts[product]?.requestedWindow).toEqual({ start: '2026-10-21 08:00:00', end: '2026-10-22 08:00:00' });
      expect(samples.weatherProducts[product]?.validWindow).toBeNull();
    }
    expect(samples.indexProducts.making?.requestedWindow).toEqual({ start: '2026-10-22 20:00:00', end: '2026-10-23 20:00:00' });
    expect(samples.indexProducts.making?.validWindow).toBeNull();
    expect(samples.indexProducts.making?.timeStatus).toContain('belongs to rainfall');
    expect(samples.indexProducts.making?.timeEvidence?.visibleLabel).toContain('累计降水：2026-10-22 20:00–2026-10-22 21:00');
    expect(samples.indexProducts.making?.timeEvidence?.visibleLabel).toContain('制茶指数未来24小时窗口');
    expect(samples.indexProducts.making?.timeEvidence?.visibleLabel).not.toMatch(/制茶指数.{0,20}20:00–2026-10-22 21:00/);
    expect(samples.indexProducts.picking?.validWindow).toBeNull();
    expect(samples.indexProducts.picking?.requestedWindow).toEqual({ start: '2026-10-22 20:00:00', end: '2026-10-23 20:00:00' });
    expect(readJson<{ fixtures: unknown[] }>('../fixtures/manifest.json').fixtures).toHaveLength(32);
  });
});

describe('approved fixed content and design provenance', () => {
  it('matches the extracted output hashes and limits content to the approved source scope', () => {
    const manifest = readJson<FixedContentManifest>('../fixtures/content/manifest.json');
    for (const [name, expectedHash] of Object.entries(manifest.outputs)) {
      const bytes = readFileSync(new URL(`../fixtures/content/${name}`, import.meta.url));
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(expectedHash);
    }

    const content = readJson<FixedContent>('../fixtures/content/fixed-content.json');
    expect(content.introductions.map(({ id }) => id)).toEqual([79, 77, 76, 75, 74, 73, 62, 59]);
    expect(content.teaCalendar).toHaveLength(14);
    expect(content.teaCalendar.some(({ id }) => id === 12)).toBe(true);
    expect(content.activeTeaStageId).toBe(12);
    expect(content.riskGuides).toHaveLength(5);
    expect(content.riskGuides.every(({ text }) => !/[<>]/.test(text))).toBe(true);

    const registry = readJson<{ fixtures: unknown[] }>('../fixtures/manifest.json');
    expect(registry.fixtures).toHaveLength(32);
  });

  it('has a provenance entry matching every declared CSS token value', () => {
    const css = readText('../src/styles.css');
    const root = css.match(/:root\s*\{([\s\S]*?)\}/)?.[1];
    expect(root).toBeDefined();
    const values = [...(root ?? '').matchAll(/^\s*(--[\w-]+)\s*:\s*([^;]+);/gm)];
    const provenance = readJson<{ tokens: Record<string, { value: string; source: string }> }>('../src/tokens.provenance.json');

    expect(values.length).toBeGreaterThan(0);
    for (const [, name, rawValue] of values) {
      expect(provenance.tokens[name ?? '']).toBeDefined();
      expect(provenance.tokens[name ?? '']?.value).toBe(rawValue?.trim());
      expect(provenance.tokens[name ?? '']?.source.length).toBeGreaterThan(0);
    }
  });
});
