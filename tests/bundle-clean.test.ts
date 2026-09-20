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
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { scanTextForLeakage, cleanHostPaths, scanBundleDir } from '../src/export/bundle-clean';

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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ac-clean-'));
  try {
    fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify({ overview: { events: 1 } }));
    const { findings } = scanBundleDir(dir, []);
    assert.strictEqual(findings.total, 0, '干净目录命中应为 0');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('scanBundleDir 捕获目录内嵌入的宿主绝对路径并采样', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ac-dirty-'));
  try {
    fs.writeFileSync(path.join(dir, 'note.txt'), 'leak C:\\Users\\victim\\pw');
    const { findings } = scanBundleDir(dir, []);
    assert.ok(findings.hostAbsolutePath >= 1, '应捕获目录内宿主绝对路径');
    assert.ok(findings.samples.length > 0, '应提供命中样本供告警');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
