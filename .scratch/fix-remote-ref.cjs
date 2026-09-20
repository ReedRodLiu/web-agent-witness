// 修复 refs/remotes/origin/master —— git fetch 报告成功但静默零写入（本项目反复出现的引用层故障）。
// 用法: node .scratch/fix-remote-ref.cjs <sha> [ref]
// 理由: git update-ref / git fetch 在本机 Git Bash 下会静默失败，故直接写 ref 文件。
const fs = require('fs');
const path = require('path');

const sha = process.argv[2];
const ref = process.argv[3] || 'refs/remotes/origin/master';

if (!sha || !/^[0-9a-f]{40}$/.test(sha)) {
  console.error('ERROR: 需要一个 40 位十六进制 sha');
  process.exit(2);
}

const gitDir = path.resolve('.git');
const refPath = path.join(gitDir, ...ref.split('/'));

fs.mkdirSync(path.dirname(refPath), { recursive: true });
// ref 文件格式: <sha>\n（无 BOM、LF 结尾）
fs.writeFileSync(refPath, sha + '\n', { encoding: 'utf8' });

console.log('WROTE=' + refPath);
console.log('SHA=' + sha);
console.log('READBACK=' + fs.readFileSync(refPath, 'utf8').trim());
