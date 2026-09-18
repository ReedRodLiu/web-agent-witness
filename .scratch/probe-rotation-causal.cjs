/**
 * 因果探针：轮转预算失控是否源于「tick 调度延迟 + 码率跳升」。
 * 手法：同一标准档用例，只改 tickMs（1000 → 50），看 2.69× 离群段是否消失。
 * 不修改任何产品代码、不修改测试断言，只注入环境变量。
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const REPO = process.cwd();
const fixture = require(path.join(REPO, 'fixture', 'server.js'));

(async () => {
  const f = await fixture.startFixture();
  const results = [];
  for (const tickMs of [1000, 50]) {
    const tag = 'tick' + tickMs + '-' + Date.now().toString(36);
    const root = path.join(os.tmpdir(), 'ac-rotation-probe', tag);
    fs.rmSync(root, { recursive: true, force: true });
    fs.mkdirSync(root, { recursive: true });
    const runDir = path.join(root, 'run');
    fs.mkdirSync(runDir, { recursive: true });
    const env = Object.assign({}, process.env, {
      AC_VIDEO_LIMITS_JSON: JSON.stringify({ segMaxBytes: 15000, sessionSoftLimitBytes: 40000, minSegmentMs: 50, tickMs, bytesPerMsSeed: 116.25 }),
      AC_LONG_SHOT_LIMITS_JSON: JSON.stringify({ minIntervalMs: 800, reminderBytes: 4096 }),
    });
    const code = await new Promise((res) => {
      const c = spawn(process.execPath, [path.join(REPO, 'dist', 'src', 'capture', 'capture-child.js'), '--run-dir', runDir, '--url', f.longLabUrl, '--demo', 'fixture/demo-driver-av.js', '--demo-stop', 'float', '--profile', 'standard'], { cwd: REPO, stdio: 'ignore', env });
      c.on('exit', (x) => res(x));
    });
    const rows = fs.readFileSync(path.join(runDir, 'raw', 'timeline.ndjson'), 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
    const segs = rows.filter((r) => r.kind === 'video.seg');
    const ratios = segs.map((s) => ({ seq: s.seq, ratio: +(s.size / 15000).toFixed(2), dur: s.endMs - s.startMs, size: s.size }));
    results.push({ tickMs, code, segCount: segs.length, max: Math.max(...ratios.map((r) => r.ratio)), ratios });
  }
  f.close();
  fs.writeFileSync(path.join(REPO, '.scratch', 'probe-rotation-causal.json'), JSON.stringify(results, null, 1));
  for (const r of results) {
    console.log('\n=== tickMs=' + r.tickMs + ' exit=' + r.code + ' 段数=' + r.segCount + ' 单段最大=' + r.max + '× ===');
    for (const x of r.ratios) console.log('  seq' + String(x.seq).padStart(3) + ' ' + String(x.size).padStart(7) + 'B ' + String(x.dur).padStart(6) + 'ms ' + x.ratio + '×' + (x.ratio > 2.5 ? '  <== 超界' : ''));
  }
})();
