// 更新 PROGRESS.md 的 R1-5 隐患行：标记 CLOSED 并写入定性更正
const fs = require('fs');
const p = '.scratch/v1-implementation/PROGRESS.md';
const lines = fs.readFileSync(p, 'utf8').split(/\r?\n/);
const i = lines.findIndex((l) => l.startsWith('| **R1-5** |'));
if (i < 0) { console.error('未找到 R1-5 行'); process.exit(2); }

const NEW = '| **R1-5** | **policy 完备性门禁的扫描面可被测试自身写脏 → 假 RED** | **✅ CLOSED（2026-10-06 随票 20 收口修复）**。原登记定性「测试侧门禁健壮性缺陷，非产品/策略缺口」**已被实测推翻并拆分**：单变量对照（只改 dist 产物 `roots` → `[\'out\']`，跑完字节级复原）后门禁**仍 FAIL**、收敛为 1 项 `/summary/dialogOverlays/*/dialog`，且该键在 `out/` 正式 A/B 中**确实存在** ⇒ 真实成因 = **①扫描面过宽（假 RED）+ ②声明面真实缺口**两个独立问题叠加。**两半已各自修复**：① 语料根收窄为 `[\'out\']`（测试夹具一律写 `os.tmpdir()` 的 `ac-*`，不写 `out/`），另开 `AC_POLICY_CORPUS` 供 CI 覆盖；② `structuralKeys` 增补页面身份 id 三键 `from`/`to`/`dialog`（73→76，写明 provenance；`dialog` 经变异自证非恒真）。**效果**：正式语料 77 项用户数据面 UNCLASSIFIED=0，`policy-completeness` FAIL→10/10 PASS，unit 由 3 fail→2 fail（余 2 处经**基线对照实测**确认非本轮引入）。详见 §1.5。原历史记录（本轮推翻前的观测）保留于本行下方「历史登记」小节。 | ~~修法建议：收窄扫描根到显式声明的语料路径~~ **已实施**；~~严禁用「给这些位置补 policy」来消除~~ —— 遵此纪律：**只**对经穷举写入点确认为程序生成的 `from`/`to`/`dialog` 补声明，**未**对夹具形态键做任何补声明（`stepLabel`/`warning` 在正式语料中值全为 `null`、`src` 属 `/vocabulary/*`，已正确归 scaffold/docDict）。**残留 open**：无 |';

lines[i] = NEW;
fs.writeFileSync(p, lines.join('\n'));
console.log('R1-5 行已更新（原行长度 ' + '见 git diff' + '）');
console.log('新行前 120 字: ' + NEW.slice(0, 120));
