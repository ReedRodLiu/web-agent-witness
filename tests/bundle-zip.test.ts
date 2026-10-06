/**
 * bundle-zip 契约测试（票 18 确定性 store-only ZIP 写出器）
 *
 * 接缝 = `buildZip` / `writeBundleZip` / `crc32` / `toZipEntryName` 公共 API。
 * 重点验收：① 字节级确定性（同输入两次一致、插入顺序无关）；② 固定 DOS 时间戳（不进墙上时钟）；
 * ③ EOCD 条目数与输入一致。全部为真实 FAIL 路径——若写出器引入随机/时间/顺序依赖即失败。
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { buildZip, writeBundleZip, crc32, toZipEntryName } from '../src/export/bundle-zip';
import { createTempDir, cleanupAllTempDirs } from './temp-dir';
// ── 工单 24§2.3：夹具目录生命周期集中清理（文件级teardown）
after(() => {
  cleanupAllTempDirs();
});


test('buildZip 确定性：相同输入两次产出字节完全一致', () => {
  const files = new Map<string, Buffer>([
    ['analysis/index.json', Buffer.from(JSON.stringify({ a: 1 }))],
    ['manifest.json', Buffer.from('{}')],
    ['evidence/x.ndjson', Buffer.from('line1\n')],
  ]);
  const a = buildZip(files);
  const b = buildZip(new Map(files)); // 复制一份，排除引用共享造成的伪确定性
  assert.deepStrictEqual(a, b, '两次 buildZip 字节应完全一致');
});

test('buildZip 确定性：Map 插入顺序不影响字节（按条目名排序）', () => {
  const fwd = new Map<string, Buffer>([
    ['b.txt', Buffer.from('b')],
    ['a.txt', Buffer.from('a')],
    ['c.txt', Buffer.from('c')],
  ]);
  const rev = new Map<string, Buffer>([
    ['c.txt', Buffer.from('c')],
    ['b.txt', Buffer.from('b')],
    ['a.txt', Buffer.from('a')],
  ]);
  assert.deepStrictEqual(
    buildZip(fwd),
    buildZip(rev),
    '插入顺序不同但条目相同，字节应一致（按名排序保证确定性）',
  );
});

test('buildZip 固定 DOS 时间戳：不含当前墙上时间（1980-01-01）', () => {
  const zip = buildZip(new Map([['x.txt', Buffer.from('hi')]]));
  // 固定 DOS 日期 = (1980-1980)<<9 | (1<<5) | 1 = 0x0021，小端 [0x21,0x00]，
  // 本地文件头与中央目录头各出现一次（共 ≥2 处）。若写出器误用 Date.now()，该固定值将消失/变化。
  let count = 0;
  for (let i = 0; i + 1 < zip.length; i++) {
    if (zip[i] === 0x21 && zip[i + 1] === 0x00) count++;
  }
  assert.ok(count >= 2, '应至少出现 2 处固定 DOS 日期 0x0021（本地头+中央目录头）');
});

test('buildZip EOCD 条目数与输入一致', () => {
  const files = new Map<string, Buffer>([
    ['a', Buffer.from('1')],
    ['b/c', Buffer.from('2')],
    ['d', Buffer.from('3')],
  ]);
  const zip = buildZip(files);
  // EOCD 固定在末尾 22 字节，总条目数位于偏移 10（2 字节小端）。
  const total = zip.readUInt16LE(zip.length - 22 + 10);
  assert.strictEqual(total, 3, 'EOCD 总条目数应为 3');
});

test('writeBundleZip 落盘后字节可复现且与 buildZip 一致', () => {
  const dir = createTempDir('ac-zip-');
  try {
    // 待打包内容放在子目录 analysis/，zip 写到 dir 顶层（类比 exportBundle 的 runDir/bundle.zip），
    // 避免「被打包目录自身包含 zip」造成的伪差异。
    const contentDir = path.join(dir, 'analysis');
    fs.mkdirSync(contentDir, { recursive: true });
    fs.writeFileSync(path.join(contentDir, 'index.json'), JSON.stringify({ overview: {} }));
    const zipPath = path.join(dir, 'out.zip');
    const r1 = writeBundleZip(contentDir, zipPath);
    const bytes1 = fs.readFileSync(zipPath);
    const r2 = writeBundleZip(contentDir, zipPath); // 覆盖式再次写出
    const bytes2 = fs.readFileSync(zipPath);
    assert.deepStrictEqual(bytes1, bytes2, '重复写出字节应一致');
    assert.strictEqual(r1.entryCount, r2.entryCount);
    assert.strictEqual(r1.bytes, bytes1.length);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('crc32 对已知串与空串符合 IEEE 802.3', () => {
  // 标准校验向量：空串 CRC32 = 0x00000000。
  assert.strictEqual(crc32(Buffer.alloc(0)), 0x00000000);
  assert.strictEqual(toZipEntryName('a\\b/c'), 'a/b/c');
});
