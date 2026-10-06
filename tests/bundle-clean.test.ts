/**
 * bundle-clean 契约测试（票 18 打包前三重保险 + 全局洁净扫描）
 *
 * 接缝 = `scanTextForLeakage` / `cleanHostPaths` / `scanBundleDir` 公共 API。
 * 重点验收：
 *  ① 严格区分「描述性提及 raw/」（中文叙述）与「真实 raw 引用」——前者不得误判；
 *  ② 宿主绝对路径（盘符 / /Users/ / /home/）检测；
 *  ③ 已知根清洗（三重保险之一）；
 *  ④ 目录级扫描对干净目录返回 0、对含泄漏目录如实捕获并采样。
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { scanTextForLeakage, cleanHostPaths, scanBundleDir } from '../src/export/bundle-clean';
import { createTempDir, cleanupAllTempDirs } from './temp-dir';
// ── 工单 24§2.3：夹具目录生命周期集中清理（文件级teardown）
after(() => {
  cleanupAllTempDirs();
});


test('描述性提及 raw/ 不误判（中文叙述里的「（raw/）」命中 0）', () => {
  const text = '原始档案说明：采集记录暂存于（raw/）目录，本句仅为描述性提及，不含真实引用。';
  const f = scanTextForLeakage(text, []);
  assert.strictEqual(f.rawPathLiteral, 0, '描述性提及不应计入 raw 路径命中');
  assert.strictEqual(f.total, 0);
});

test('真实 raw 引用 raw/<ASCII段> 应被识别（正反斜杠）', () => {
  const f = scanTextForLeakage('see raw/timeline.ndjson and raw\\blobs\\a.bin', []);
  assert.ok(f.rawPathLiteral >= 2, '应识别正反斜杠两种 raw 真实引用');
});

test('宿主绝对路径（盘符）应被识别', () => {
  const f = scanTextForLeakage('open C:\\Users\\me\\secret and D:/data/x', []);
  assert.ok(f.hostAbsolutePath >= 2, '应识别两种盘符绝对路径');
});

test('UNIX 宿主路径 /Users/ 与 /home/ 应被识别', () => {
  const f = scanTextForLeakage('path /Users/alice/x and /home/bob/y', []);
  assert.ok(f.hostAbsolutePath >= 2);
});

test('cleanHostPaths 剔除已知根（三重保险清洗）', () => {
  const root = 'D:/dev/project';
  const text = 'stored at D:/dev/project/profile/r and D:\\dev\\project\\x';
  const out = cleanHostPaths(text, [root]);
  assert.ok(!out.includes(root), '应剔除已知根');
});

test('scanBundleDir 对干净目录返回 total 0', () => {
  const dir = createTempDir('ac-clean-');
  try {
    fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify({ overview: { events: 1 } }));
    const { findings } = scanBundleDir(dir, []);
    assert.strictEqual(findings.total, 0, '干净目录命中应为 0');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('scanBundleDir 捕获目录内嵌入的宿主绝对路径并采样', () => {
  const dir = createTempDir('ac-dirty-');
  try {
    fs.writeFileSync(path.join(dir, 'note.txt'), 'leak C:\\Users\\victim\\pw');
    const { findings } = scanBundleDir(dir, []);
    assert.ok(findings.hostAbsolutePath >= 1, '应捕获目录内宿主绝对路径');
    assert.ok(findings.samples.length > 0, '应提供命中样本供告警');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('JSON 说明中的转义引号不误报，但真实路径、盘符根与 Unicode 转义路径仍被捕获', () => {
  const dir = createTempDir('ac-json-path-');
  try {
    const file = path.join(dir, 'struct.json');
    fs.writeFileSync(file, JSON.stringify({ legend: '{t:"…"} 是可见文本' }));
    assert.strictEqual(scanBundleDir(dir, []).findings.total, 0);
    fs.writeFileSync(file, JSON.stringify({ legend: '{t:"…"}', path: 'C:\\目录\\秘密', root: 'D:\\' }));
    assert.strictEqual(scanBundleDir(dir, []).findings.hostAbsolutePath, 2);
    fs.writeFileSync(file, '{"path":"\\u0043\\u003a\\u005cUsers\\u005cvictim"}');
    assert.strictEqual(scanBundleDir(dir, []).findings.hostAbsolutePath, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('NDJSON 解码逐行路径；损坏的 JSON 行仍扫描完整原文', () => {
  const dir = createTempDir('ac-ndjson-path-');
  try {
    fs.writeFileSync(path.join(dir, 'events.ndjson'), [
      JSON.stringify({ legend: '{t:"…"}' }),
      JSON.stringify({ saved: 'E:\\目录\\文件' }),
      '{broken path F:/private/file',
    ].join('\n'));
    assert.strictEqual(scanBundleDir(dir, []).findings.hostAbsolutePath, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('二进制扫描保留全部字节，不漏掉含中文目录或非打印字节的盘符路径', () => {
  const dir = createTempDir('ac-binary-path-');
  try {
    fs.writeFileSync(path.join(dir, 'unicode.bin'), Buffer.concat([
      Buffer.from([0, 255]), Buffer.from('C:\\目录\\秘密'), Buffer.from([0]),
    ]));
    fs.writeFileSync(path.join(dir, 'opaque.bin'), Buffer.concat([
      Buffer.from([0]), Buffer.from('D:\\'), Buffer.from([0xff, 0x80]),
    ]));
    assert.strictEqual(scanBundleDir(dir, []).findings.hostAbsolutePath, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
