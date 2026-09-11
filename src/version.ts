/**
 * version.ts — 工具链版本登记（manifest.tool 与时间线首行 meta.session.tool）
 */
import { createRequire } from 'module';

const requirePkg = createRequire(__filename);

/** 本采集工具自身的版本（随工程演进而 bump）。 */
export const CAPTURE_TOOL_VERSION = 'v0.1.0-ticket01';

export function nodeVersion(): string {
  return process.version;
}

export function playwrightVersion(): string {
  try {
    return String(requirePkg('playwright/package.json').version);
  } catch {
    return 'unknown';
  }
}
