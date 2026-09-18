# T16 RESUMPTION — 独立复审报告（干净审查子代理，未参与 T15/T16 实现与修复）

- 日期：2026-09-17
- 审查基线：主仓 HEAD `f0a770f`（contract recovery 收口）
- 模型自检门：本子代理实际模型为 `deepseek-v4-flash`（与仓纪律要求一致）
- 方法：主仓全程零改动；全部构建/变异在隔离 worktree `D:/development/rev16-resume`（`git worktree add --detach f0a770f` + node_modules junction）内进行；E2E 探针自写（`probe-e2e.js` / `probe-determinism.js` / `probe-keyname-edge.js`）

## 0. 判决

**T16 RESUMPTION PASS**（含 1 条 NOTE 级新发现，见 §4；1 条既有边界确认，见 §3）

## 1. 任务 A：T16 恢复验证（五小项）

### A1. T16 现行实现真实、完整建立在修复后的 T15 contract 之上 —— 成立

自写 E2E 探针（合成 raw 同时含全部点名的对抗形态），`runOrganize`（沙箱构建产物）生产入口实测：

| 检查 | 结果 | 证据 |
|---|---|---|
| analysis/ 全量文本原始敏感值扫描 = 0（19 个文本文件，含 `evidence/**`）| PASS | plaintext hits=[]；5 个对抗值（2 个不透明随机串 + 1 个第二形态随机串 + 手机 + 证件号）全零命中 |
| 非真空性：键名通道确实发生 | PASS | 3 个不透明串的 `sha256:<8>` 指纹全部出现在 analysis/ 文本内（值形态规则对随机串无命中，唯一可达路径 = 键名通道） |
| raw 目录字节级只读 | PASS | raw 树 8 文件 sha256 前后全等 |
| `redaction/log.json` 不含原值 | PASS | 全词表扫描零命中 |
| `redaction/rules.json` 不含原值 | PASS | 同上 |
| 日志 `where` 全部可回查（`resolveRedactionWhere`）| PASS | entries=77，unresolved=0；回查到的叶子值亦零明文 |
| `assertEvidenceReachable(analysisDir,{rawTimeline})` | PASS | A–H 全部 PASS（含 H 项 raw kind 覆盖：rawKinds=16，缺失=0；filesScanned=20；seqRefs=48）|
| 同 raw 重跑 organize，analysis/ 字节一致 | PASS | 22 文件逐文件 sha256 差集=[]（独立 `probe-determinism.js`：组织第 2 遍 vs 第 3 遍树对比；另 raw 树两次运行均不变）|

探针覆盖的对抗形态（全部实测命中，非仅"未泄漏"）：`action.submit.fields` 具名凭证 pair（jsessionid/client_secret/token）、WS 帧内嵌完整 JSON、200B 截断帧（值+键在截断窗口内）、2 层/3 层嵌套序列化、`net.request headers` 具名键（cookie/authorization/x-api-key）、`net.body` 内容副本（键名+值形态混合）、struct 具名控件（appsecret/jsessionid）、`download.record` 文件名（证件号+手机号）+ textHeadSample 内容副本。日志逐向量列证：row1 完整帧 KR12/KR11、row2 截断帧 KR12、row3/row4 多层 KR11/KR12、body-digests VR01/KR12/KR11×2、downloads KR11+VR01。

### A2. KEEP/ADAPT/DISCARD 分类属实 —— 属实（无 BLOCK 级反例）

独立 grep/通读核验三条声称：

1. **无手写脱敏**：`src/organize/evidence.ts`、`src/verify/evidence-reachability.ts` 内零 `crypto`/`createHash`/`.replace(` 调用；对 `sha256`/`<password>`/`<idcard>` 等的命中仅为字段搬运白名单（`pickRows`）与文档字符串。T16 全部文本脱敏只经 `RedactionEngine.redactDoc`（同一引擎实例传入，organize-cli 单点创建）。
2. **无第二份规则源副本**：T16 两文件零 KR/VR 模式串；唯一条 e 规则引为 `import { SECRET_KEY_RE_SOURCE } from '../capture/suppress'`，用途为**登记回显**（`captureSecretKeyWordlist` 字段与 index.redaction 同源声明），不参与判定。实测：evidence/index.json 里的词表字段 === rules.json 同字段 === KR00.pattern（三者逐字相等，且 `rulesFingerprint` 三处同值 `sha256:4f3fc075`，由引擎指纹读取而非重算）。
3. **无依赖旧 T15 错误行为的补偿逻辑**：T16 两文件零 `legacy/compat/workaround/补偿/兼容` 语义代码；`fallbackMedium` 接线是修复后契约的正向使用（该参数在修复后的 redaction.ts 契约面内），不是对旧行为的绕行。反向核验：修复前基线 `c9c106a` 的 `redactDoc` 签名**根本没有** `headerKeys`/`fallbackMedium`/`resolveRedactionWhere`/JSON 感知递归（`git show c9c106a:src/organize/redaction.ts` 实测仅有 `userDataKeys` 单门），故 T16 现存代码不可能建立在旧错误行为上——它依赖的每个契约面都是修复后才存在的。

DISCARD=无 —— 与登记一致。

### A3. 测试门禁（沙箱 `f0a770f` 源码重建）

- T16 相关三套件：`node --test dist/tests/organize-evidence.test.js dist/tests/organize-redaction.test.js dist/tests/redaction-consumer-contract.test.js` → **52/52 PASS**（36+14+2；与「374 基线 = 前三轮 370 + T15 侧 3 + 锁⑱」的算术一致）
- 全量 `node --test "dist/tests/*.test.js"` → **374/374 PASS, 0 fail**（复原后的干净 dist 上复跑两次均绿）

## 2. 任务 B：`b5f75a2` delta 复审（三项）

### B1. 阳性对照差分断言（tests/organize-redaction.test.ts:660-662, 736-740）

- (a) **非恒真**：断言主体为 `pre.includes(SESS) && pre.includes(KEY)`，其取值依赖运行时采集的 `preTexts` 数组内容，非语法恒真（旧式 `('x'+SESS+'y').includes(SESS)` 是纯语法恒真，已消失）。
- (b) **preTexts 确在脱敏前采集**：源码级核对 4 处 `preTexts.push(JSON.stringify(...))` 全部位于对应 `eng.redactDoc(...)` 调用**之前**（pair/ws/hdr/body 四处逐一比对）。
- (c) **变异杀死**：沙箱 dist 逐字节级变异——
  - MUT-B1a（仅移动 pair 一处 push 到 redactDoc 后）：**未杀**（14/14 绿）——单处移动不足以翻转，`pre` 其余三处仍含原值；已如实记录；
  - MUT-B1b（四处 push 全部移到各自 redactDoc 之后）：**杀死**，失败点 = `阳性对照：脱敏前文档确实含原值（同一扫描器可发现）`（1 fail / 14）。说明该断言对「快照时机整体错位」有判别力。
  - 复原：文件 sha256 回到基线 `2b2729ce…`，套件回绿 14/14。

### B2. 「复核锁⑱」（tests/organize-evidence.test.ts:1496-1525）

- (a) **两组指定变异（沙箱 dist，逐次 sha256 复原）**：
  - MUT1 移除 `dist/src/organize/evidence.js` 中 net-ws 的 `fallbackMedium:'netBody'` → **恰 1 kill**（36 中 35 pass / 1 fail），失败点 = 锁⑱ `net-ws.ndjson 命中按 netBody 归属`，实测 medium 归集 `["netUrl"×4,"struct"×2]`——兜底通道确实回落 struct，被锁精准抓到；
  - MUT2 移除 body-digests 的 `fallbackMedium:'netBody'` → **恰 1 kill**（35/36），失败点 = `body-digests.ndjson 命中按 netBody 归属`，实测 `["netUrl"×2,"struct"×4]`；
  - 复原：`evidence.js` sha256 逐次回到基线 `6413feb9…`，套件回绿 36/36。（与提交自述「36 中 1 失败」逐字相符。）
- 附加（核验文档所称 "downloads 由 textAuto 断言抓到"）：MUT3 移除 downloads 的 `fallbackMedium` → 杀死 2 条：锁⑱ 的 downloads 断言 + organize-redaction 套件 `票15 index.json.redaction 真实声明` 的 textAuto 期望（实测 textAuto=[netUrl,struct,action]，缺 netBody）——文档所称路径属实。
- (b) **误伤检查**：`stats.byMedium` 与 entries 逐条归集的一致性断言在正常产物上无假失败——两 fixture（makeLeakProbeRun / makeEvidenceRun）在未变异与全部复原后均 36/36 绿；我在自写 E2E 探针（更复杂的 19 行 raw）上独立重算 `stats.byMedium` vs entries 归集，二者也完全一致（`{"netUrl":50,"struct":12,"netHeader":4,"netBody":11}`）。
- 结论：锁⑱有效（对三种接线逐一杀死）、不误伤、其一致性断言覆盖「统计早于证据包 pass」类错误。

### B3. 文档登记与实测一致性

- **裁定 A 三条漏测根因 —— 逐条独立证实为真**：① fixture coverage gap：`git show c9c106a:tests/organize-redaction.test.ts` 原 fixture 的敏感值（phone/phone2/idcard/email/intranetIp/jwt/keyval/privateKey/downloadFilename）全部可被 VR01–VR08 值形态规则命中，且全文无 `fields:` pair 形态；② consumer contract 未测试：`tests/redaction-consumer-contract.test.ts` 首现于 `051789a`（`git log` 单条历史），且该文件确零引用 `evidence.ts`/`evidence-reachability.ts`；③ 断言强度：原「零明文扫描」实现 `scanValueRuleHits` 仅遍历 `ruleset.valueRules`（git show 实测），键名规则不在扫描面内。
- **边界㈠「裸 `key` 头名」—— 亲手复现属实**：`headerKeys:true` 下 `{key:<不透明凭据>, x-api-key:<同值>, authorization:<同值>, cookie:<同值>}` → `key` 原样明文穿透（`BARE_KEY_PLAINTEXT_PASSTHROUGH=true`），x-api-key/authorization/cookie 均 hash。核因：KR04 词根 `token|secret|credential|signature|session` 无 `key`，KR01–KR05 无裸 `key`；capture 侧词表注释明写「**不含裸 `key`**」（`src/capture/suppress.ts:60-67`）。与登记口径一致：既有边界、非本轮引入、授权矩阵外。
- **边界㈡「VR04 的 10/8 分支掩码」—— 亲手复现属实**：`10.20.30.40` → `*.40`（末段保留），`192.168.5.7` → `192.168.*.*`，`172.16.9.9` → `172.16.*.*`。机制与登记解释一致：VR04 交替支 `10` 只吃三段（`10.20.30` 成 match，`.40` 在 match 外），掩码函数对三段输入回落 `*`。逐字比对 `.scratch/v1-roadmap/prototypes/10-redaction-scope/rules-draft.json`（c9c106a）与现行 `config/default-rules.json`：VR04 行逐字相同 → "原型逐字继承、非本轮引入" 属实；原值零明文不受影响（值已变为 `*.40`，原始 IP 不残留）。
- 另核：PROGRESS §1.5 所称验证入口 `node --test dist/tests/organize-redaction.test.js dist/tests/redaction-consumer-contract.test.js` = 16/16 实测成立（14+2）。

## 3. 既有边界确认（非本轮引入，已登记口径复核）

修复前基线 `c9c106a` 引擎无 `headerKeys`/`fallbackMedium`/JSON 递归/where 下钻——T15 缺陷（裁定 A）的四个机制面均属实；现行实现四个面全部在位（我的 E2E 探针逐一实测命中）。

## 4. 新发现

### NOTE-1（本轮新发现，建议登记，不判 BLOCK）：不透明秘密值出现在 JSON **属性名**位置时明文穿透

- 形态：raw body（或 WS JSON 载荷）中，秘密字符串作为 JSON 对象的**键名**使用，如 `{"data":{"<token 值>":{"role":"admin"}}}`。
- 实测（`probe-keyname-edge.js`，生产入口 `runOrganize`）：`evidence/body-digests.ndjson` 的 `digest.keys[]`（`data.Zq7xK2mVpR4t9nBc`）与 `digest.sample` 的键位置均落出原值，`analysis/` 全量明文扫描命中，`redaction/log.json` 零条目——零明文红线在该形态下不成立。
- 机制：引擎 `walk()` 有意不改对象结构键（"不改对象结构键，故七清单 schema 键不受影响"），键名只在"作为触发值规则的依据"意义上被读取；T16 的 body 摘要 `collectKeys`/`truncateSample` 恰好把用户数据的键名发布进 B 类件。
- 可达性评估：需要秘密以**属性名**出现（如 session→map 的键控语义），非常见形态但真实可达；值位置同值会被正确 hash（对照组实测 `VALUE_POSITION_REDACTED=true`）。
- 与判决的关系：不影响「T16 建立在修复后 contract 上」的结论，也不影响 delta 三项（锁全部有效、文档登记的断言全部属实）；属既有设计边界的未登记残余面，与仓库已登记的「内联正则量词上限」同族。建议：schema 追记补登该边界（或由 HITL 裁定键名面策略——改键会动 JSON 结构，宜慎重）。
- 严重度：**NOTE**（非 BLOCK：不推翻恢复前提，不推翻 delta 有效性；但"零明文"宣称在该形态下需要附条件登记）。

### NOTE-2（复核方法学，如实）：B1(c) 的"把 preTexts 移到脱敏后"变形有粒度差异

- 单处移动不杀、四处全移才杀（见 B1(c)）。断言机制本身有效且非恒真，但若未来只有单个文档快照错位，该差分断言可能不足以观测；当前形态下（四处快照）判为合格。

## 5. 我执行过的变异清单（全部在沙箱内，逐次 sha256 复原）

| # | 变异对象 | 变异内容 | 结果 | 失败点 | 复原验证 |
|---|---|---|---|---|---|
| MUT1 | 沙箱 dist/src/organize/evidence.js | 移除 net-ws `fallbackMedium:'netBody'` | **杀死**（35/36） | 锁⑱ net-ws 归属断言（实测 struct×2 混入） | sha256 回 `6413feb9…`，36/36 绿 |
| MUT2 | 同上 | 移除 body-digests `fallbackMedium:'netBody'` | **杀死**（35/36） | 锁⑱ body-digests 归属断言（实测 struct×4） | sha256 同基线，36/36 绿 |
| MUT3 | 同上 | 移除 downloads `fallbackMedium:'netBody'` | **杀死 2 条**（50/52） | 锁⑱ downloads 断言 + redaction 套件 textAuto 期望 | sha256 同基线，52/52 绿 |
| MUT-B1a | 沙箱 dist/tests/organize-redaction.test.js | 仅 pair 的 preTexts.push 移到 redactDoc 后 | **未杀**（14/14）——如实记录 | — | sha256 回基线 |
| MUT-B1b | 同上 | 四处 preTexts.push 全部移到各自 redactDoc 后 | **杀死**（13/14） | `阳性对照：脱敏前文档确实含原值` | sha256 回 `2b2729ce…`，14/14 绿 |

## 6. 我修改过的文件

- 主仓：**零改动**（`git status --porcelain | grep -v '^?? .scratch'` 为空；无 content diff）
- 新增（仅 `.scratch/t16-resumption/`）：`REPORT.md`、`probe-e2e.js`、`probe-determinism.js`、`probe-keyname-edge.js`、`baseline-sha256.txt`
- 沙箱 `D:/development/rev16-resume`：构建产物与临时变异（已全部逐字节复原至基线 sha256，随后按安全配方拆除——先 `fs.unlinkSync(node_modules)` 再 `git worktree remove --force`）
