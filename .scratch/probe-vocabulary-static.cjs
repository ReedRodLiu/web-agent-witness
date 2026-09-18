/* 探针9：VOCABULARY 静态性判据的**精确**形态
 * 目的：区分「真字符串拼接」与「中文正文里的加号字符」，
 * 给 policy-completeness.test.ts §3 一个非恒真、可证的判据。
 */
const fs = require('fs');
const src = fs.readFileSync('src/organize/organize-cli.ts', 'utf8');
const s = src.indexOf('const VOCABULARY');
const e = src.indexOf('\n};', s);
const body = src.slice(s, e);

// 判据 A：真拼接 = `+` 后面（可有空白）紧跟引号
const realConcat = [...body.matchAll(/\+(\s*)['"`]/g)].length;

// 判据 B：`+` 后面不是引号 → 疑似非字面量。逐个判定它是否位于字符串**内部**
let inside = 0;
const outside = [];
for (const m of body.matchAll(/\+(\s*)([^'"\s`])/g)) {
  const i = m.index;
  let q = 0;
  for (let k = 0; k < i; k++) {
    if (body[k] === "'" && body[k - 1] !== '\\') q++;
  }
  if (q % 2 === 1) inside++;
  else outside.push(body.slice(Math.max(0, i - 45), i + 45));
}

console.log('VOCABULARY 块长度:', body.length, '字符');
console.log('判据A — 真字符串拼接（+ 后紧跟引号）:', realConcat);
console.log('判据B — 加号位于字符串**内部**（正文里的加号字符）:', inside);
console.log('判据B — 加号位于字符串**外部**且后非引号（= 真缺陷）:', outside.length);
for (const o of outside.slice(0, 8)) console.log('   ✗', JSON.stringify(o));
console.log();
console.log('模板插值 ${ :', body.includes('${'));
console.log('变量引用式赋值 key: Identifier, :', /:\s*[A-Za-z_$][A-Za-z0-9_$]*\s*,/.test(body));
console.log();
console.log('结论：真缺陷 =', outside.length, '→', outside.length === 0 ? 'VOCABULARY 全静态，判据成立' : '须修');
