# Ticket 15 → 16 Contract Recovery 轮次 corrective patch 独立复核报告

- Verdict（首行二值）: **T15 RECOVERY PASS**
- 复核人: 独立审查子代理（未参与任何 Ticket 15/16 实现）
- 模型自检（第 0 步）: 本会话运行模型为 **deepseek-v4-flash**（系统身份 f84a0624…/deepseek-v4-flash），满足本仓审查子代理纪律，无需降级注明。
- 复核日期: 2026-09-17
- 被审对象: 主仓 HEAD `051789a`（"test(v1-15/16): T15→T16 contract recovery——缺陷最小 fixture 永久锁 + 独立消费者契约测试"），以及其声称的修复链 `fea4293 / 26fd19f / 1e77910 / f243270 / 5b2ad74 / 30cd06f / a28d982 / d5ae1cd / 65fd5ab`。
- 隔离方式: 两个隔离 worktree（`D:/development/recov15-review` = c9c106a；`D:/development/recov15-head` = 051789a 干净重建），probe 脚本放 `D:/development/recov15-review-probe/`。主仓工作树零改动（见文末自查）。

---

## 0. 复核方法与独立证据总览

| 证据 | 命令/位置 | 结果 |
|---|---|---|
| 主仓基线 | `node --test dist/tests/organize-redaction.test.js dist/tests/redaction-consumer-contract.test.js`（跑 3 次） | 16/16 pass ×3，确定性 |
| 主仓 organize 全子集 | `node --test dist/tests/organize-*.test.js` | 123/123 pass |
| 隔离 HEAD 构建（051789a）| `git worktree add --detach D:/development/recov15-head 051789a` + `npx tsc -p tsconfig.json` | 构建成功；`dist/src/organize/redaction.js` sha256 = `58d3381b…` **与主仓现存 dist 逐字节相同**（主仓 dist 是当前 HEAD 的真实构建） |
| 隔离 c9c106a 构建 | `git worktree add --detach D:/development/recov15-review c9c106a` + 构建 | 构建成功；`resolveRedactionWhere` 导出 = 0 次（不存在） |
| 独立引擎探针（自写）| `D:/development/recov15-review-probe/probe-recovery.js`（7 向量，两个构建各跑） | HEAD 全 REDACTED-CLEAN（除对照）；c9c106a 全 LEAK |
| 独立端到端探针（自写）| `probe-e2e.js` / `probe-e2e2.js`（合成 run → `runOrganize` 生产入口） | 零泄漏 / raw 字节只读 / 日志与 rules.json 无原值 / where 全可回查 |
| 变异自证（我设计 2 组 + 复跑仓库 6 组 + 附加 3 组）| `mutate-review.js` / `mutate-all.js` / `probe-mutation.js` / `seam-mutation4.js` / `seam-all-three.js` | 见 R3；全部被杀且逐字节复原 |

---

## R1. 票 15 原 checklist 11 条是否仍全部成立 —— **成立（11/11），无一条失效**

逐条对照现实现/现测试（每条均以 HEAD 构建实测或测试原文为依据）：

| # | checklist 条 | 现实现/测试锚点 | 结论 |
|---|---|---|---|
| 1 | 四档动作 drop/placeholder/hash/mask 生效 + mask 保类型形状 | 引擎 `applyAction`/`MASKS`（redaction.ts:190–226）；测试「票15 四档动作各一例」；我的补充探针实测 drop(私钥块→空串)/placeholder(`<password>`/`<idcard>`)/hash(`sha256:…`)/mask(`139****2223`、`192.168.*.*`、`a***@b.co`、`张*丰`) | 成立 |
| 2 | 介质矩阵生效（文本类全部自动脱敏）| netUrl/struct/action 由票 15 测试锁；netHeader/netBody 由票 16 证据包锁（`headerKeys`/`fallbackMedium`）；我的 e2e 探针实测 textAuto=`[netHeader,netUrl,netBody,struct,action]` 且对应介质命中入日志；console/storage/html 当前无 B 类落点（`notIncluded` 如实声明，engine 对其有通道与开关，非虚报） | 成立 |
| 3 | 截图/视频不自动模糊 + `review-checklist.md` | `buildReviewChecklist`；测试「review-checklist 两态」+ 「端口锁」+「端口锁边界」；我的 e2e 产包含 review-checklist（8 evidence 文件外并列为 redaction 三件）| 成立 |
| 4 | 规则三件套必落盘 | 测试「规则快照必落盘」「用户覆盖文件生效」；我的 e2e 实测 `rules.json` 含 `rulesFingerprint`/`captureEngineEquivalence`/`source`；覆盖文件指纹变化断言在测试内 | 成立 |
| 5 | 日志三方对应（A seq ↔ B 值 ↔ 日志 where+指纹；日志不含原值）| 测试「脱敏日志三方对应」；我的 e2e 探针：10 条日志 **unresolved=0、回查值含明文=0、log.json 含原值=false**；新增最小 fixture 亦逐条回查 | 成立 |
| 6 | `index.json.redaction` 完整声明 | 测试「index.json.redaction 真实声明」，含 `mediaCoverage.textAuto` 实测枚举与 `manualReview` 截图/视频两条 | 成立 |
| 7 | B 类全量文本零原值扫描 = 0 | 测试「B 类零明文扫描」（含正向对照）；我的独立扫描器（不透明随机串 S 值）对 analysis/ 全量 18 文件零命中 | 成立 |
| 8 | `action.input.value` / `submit.fields` 具名按键名 + 匿名值形态兜底 | 新「票15 缺陷最小 fixture」pair 四态（敏感 name→KR12、安全 pair 保持、普通 name+敏感值→VR01、双敏感→name 优先）+ 票 16 seam1 + 同类介质泄漏锁④；我的独立探针 a（result: `sha256:01869e29`）+ 生产形态 `action.input.target.value` 探针（`target.name='jsessionid'` → `sha256:ce2aee64`）| 成立（修复后） |
| 9 | A 类不外发（外发纪律）| `index.redaction.sourceNote` 声明 + 票 16 `assertEvidenceReachable` E 项（无 raw 实指）；我的 e2e 产包无 raw 路径字面量 | 成立 |
| 10 | `redaction/` 三件落位 `<runId>/analysis/` | 测试「幂等与只读」断言三件落盘；我的 e2e 实测 `analysis/redaction/{rules.json,log.json,review-checklist.md}` | 成立 |
| 11 | 术语纪律（capture-time / export-time 不混用）| 测试「术语纪律与规则装载」（profile 与 note 正则断言）| 成立 |

**未发现任何一条不再成立。** 票 15 期间被更新的两处测试 hunk（`resolveWhere` 委托唯一实现、`textAuto` 增 `netBody`）经逐行核对为**如实更新**：前者删除测试内重复的指针解析实现、改调 src 唯一实现（净增强）；后者对应下载内容副本通道修正后的真实扫描通道，且补挂了「无 headers 则 netHeader 不虚报」反向断言。

---

## R2. 缺陷是否真实修复 —— **真实（HEad 全闭 / c9c106a 全泄的独立复现）**

我自写探针 `probe-recovery.js`（自造不透明随机串，非仓库 fixture 值；每向量独立引擎实例），同一脚本跑两个构建：

| 向量 | c9c106a（修复前）| 051789a（HEAD）|
|---|---|---|
| a) `{name:'jsessionid', value:'<不透明随机串>'}` pair | **LEAK**（原样穿透）| REDACTED-CLEAN（`sha256:01869e29`）|
| b) 字符串内完整 JSON（WS payload.text）| **LEAK** | REDACTED-CLEAN（串内重写为指纹）|
| c) 截断 JSON（值中途切断，parse 必失败）| **LEAK**（明文前缀残留）| REDACTED-CLEAN（`{"jsessionid": "sha256:f0c753a1`）|
| d) 多层序列化 JSON（2 层）| **LEAK** | REDACTED-CLEAN（逐层解码→递归→重编码）|
| e1) headers `x-app-key` | **LEAK** | REDACTED-CLEAN（`sha256:eb7b2f87`）|
| e2) headers 裸 `key`（对照，见 R8）| LEAK | LEAK（不变，超出 KR01–KR05 授权面）|
| f) fallbackMedium=netBody 的 body 副本 | **LEAK** | REDACTED-CLEAN（`{"token":"sha256:eb7b2f87",…}`）|
| API 面 | `headerKeys/fallbackMedium` 被运行时**静默忽略**（TS 亦编译失败）；`resolveRedactionWhere` 导出=**false** | 选项生效；导出=true |

**反证链闭合（同构建对照）**：
- c9c106a 上把新测试源码拷入编译 → `tsc` **exit=2**，报错即 `resolveRedactionWhere` 无导出 + `headerKeys/fallbackMedium` 不在签名（12 条错误）——证明新测试所依赖的接缝在旧实现不存在，缺陷非虚构。
- c9c106a 上旧票 15 套件 **11/11 全绿** ——证明旧 PASS 建立在 fixture 盲区（原 fixture 敏感值全部可被值形态规则命中，掩盖了键名通道失效），归因链与 PROGRESS §1.4 的叙述一致。
- 端到端（`probe-e2e.js`，合成 run 走 `runOrganize` 生产入口）：B 类 18 文件零泄漏、raw 字节级只读、log/rules.json 无原值、10 条日志 where 全可回查；`probe-e2e2.js` 单独确认 body-digests 行 `{"appsecret":"sha256:df00ec63",…}` 与日志 `where=evidence/body-digests.ndjson#/rows/0/digest/sample/appsecret · KR11 · netBody`。

---

## R3. 新 regression 杀伤力 —— **成立：我设计的 2 组 + 仓库 6 组全部被杀，失败点逐条对上机制**

纪律：全部变异只改隔离 worktree 的 `dist` 产物 / `config` 副本，每轮后 sha256 复核复原（全部 `restored byte-identical: true`）。

**我自己设计的 2 组（机制与仓库自带 6 组不重叠）：**

| 变异 | 内容 | 结果 | 失败点 |
|---|---|---|---|
| RA_headerscope | dist 编译产物中把 `headerScope ? matchKeyRule(…headerKey…)` 改成 `headerScope ? null`（关闭头名靶层，保留其余一切）| **杀**：pass=13 fail=3 | ①最小 fixture：`头名 KR03 hash（x-app-key…）` actual `'Qw3nB8sLdY6u'` vs expected `sha256:74008879`；②consumer P1：`头名凭证明文不得入包`；③consumer P6：`B 类 analysis/ 全量文本零明文` |
| RB_trunctail | 删掉 `scanPairsLayer` 的「无闭合引号收尾形态」第二段 replace（只留完整引号形态）| **杀**：pass=14 fail=2 | ①最小 fixture：`截断形态：明文前缀不得残留（修复前原样穿透）`；②consumer P1：`截断帧的明文前缀不得残留` |

**仓库自带 `.scratch/recov15/mutate.js` 6 组**（在我的隔离 HEAD worktree 上逐字复跑；脚本仅 `ROOT` 重指向）：全部被杀，失败点与声称机制对应：

| 变异 | 声称机制 | 实测 pass/fail | 实际失败点（AssertionError 原文）|
|---|---|---|---|
| m1_pair_aware | pair-aware 路由 | 13/3 | `敏感 name + 普通形态 value：KR12 由**兄弟 name** 决定（值形态规则对随机串无命中）`（+consumer P1/P6 两条）|
| m2_inline_scan | 内联键值对扫描 | 14/2 | `截断形态：明文前缀不得残留（修复前原样穿透）` + `截断帧的明文前缀不得残留` |
| m3_json_recursion | JSON 感知递归（parse 分支）| 15/1 | `完整 JSON 命中后重编码（语义等价、确定性）`（注：**零明文断言在 m3 下仍过**——完整/截断/多层形态已被内联扫描兜住；m3 的杀伤点落在「重编码格式」断言上，见下「观察」）|
| m4_kr12_mediums | KR12 介质面 | 13/3 | 同 m1 首两条 + consumer P6（KR12 不含 struct/action 后 pair 与串内均失效）|
| m5_kr03_appkey | KR03 x-app-key | 13/3 | `头名 KR03 hash（x-app-key 为补复核 N2 登记的缺口）` + consumer P1/P6 |
| m6_where_descent | where 字符串下钻 | 14/2 | `where 必须可回查：evidence/net-ws.ndjson#/rows/0/payload/text/jsessionid`（最小 fixture + consumer 各一条）|

**变异 × 独立探针矩阵**（`probe-mutation.js`，绕开 node:test「首断言失败即中止」，逐向量判定）：m1→仅 a 泄；m2→仅 c/d 泄；m3→无明文泄（仅格式断言失败）；RA→仅 e1 泄。与上表机制一致。

**观察（不影响达标，记录在案）**：m3 的失败点说明「JSON 感知递归」在当前实现里已与「内联扫描」互为纵深——去掉 parse 递归后零明文仍成立，只有精确重编码断言能识破。这是修复面扩大的自然结果（内联扫描提升为全文本生效），不是缺陷，但「JSON 递归」这一机制本身的**零明文**价值目前无法单独证伪（要叠加 m2 才会漏）；变异自证报告若声称「禁 JSON 递归 → 零明文失败」会与实测不符——本轮提交信息只说「全部被新 regression 杀死」，用词准确。

---

## R4. 没有为票 16 需求扩大票 15 scope —— **成立：逐项挂得上工单 10 原文；待追认项登记仍在**

| 修复内容 | 工单 10 原文依据 | 判定 |
|---|---|---|
| pair-aware（兄弟 `name` 决定 `value` 规则）| 介质矩阵 action 行「input.value / submit.fields：**具名键名规则**」+ Q6「B 类对 action.input.value 无差别过脱敏规则（具名控件走键名规则、匿名控件走值形态兜底）」 | 兑现（授权范围内）|
| JSON 感知递归 | 矩阵网络 body 行「**JSON 感知递归**（键名+值）」+ 设计缺口③「LS/JSON 字符串值需 JSON 感知递归」且明列「V1 实现必带」（原型 `redact-demo.js` 已实现） | 兑现（授权范围内）|
| `headerKeys`（headers 子键走 netHeader/headerKey 靶层）| 矩阵 netHeader 行「键名规则（KR01–KR05）」；KR01/KR02 即 headerKey 靶层 | 兑现（授权范围内）|
| `fallbackMedium`（body 内容副本按 netBody 判通道）| 矩阵 netBody 行（键名+值）；body 副本即网络 body 内容 | 兑现（授权范围内）|
| KR11/12/13 介质补 `struct/action/html` | Q1「凭证类→hash」（字段类策略，不限介质）+ action 行具名键名；**与矩阵 struct 行字面「过值规则」存在张力** | 补齐依据已如实登记，**待 HITL 追认仍在**：`config/default-rules.json` `meta.deviations` 第 3 条 + `docs/schema-v0.1.md` 2026-09-17 收口追记 ⑤ + `PROGRESS.md` §1.4「需 HITL 追认项（复审 N8）」（建议矩阵 struct 行改为「值规则 + 凭证类键名规则（KR11/12/13）」）|
| KR03 补 `x-app-key` | netHeader「键名规则（KR01–KR05）」；原 KR03/KR04 均漏该头名 | deviations 第 4 条已补登记（a28d982），schema 第二轮追记 ⑥ 同步 |

其它授权纪律核验：console 刻意不加（工单 10 明写「console 仅值形态兜底」）——`复审锁④` 定向禁 KR11/12/13 含 console 且豁免 KR00，与「KR00 含 console 的潜伏不一致」登记（N6）一致；编码变体三类 + DEEP_SCAN_MAX + 正则量词上限 + WALK_DEPTH_CAP 等边界仍在 schema 追记与 PROGRESS 如实登记（未擅自扩张匹配器）。**未发现任何修复项挂不上工单 10 承诺。**

---

## R5. 没有削弱原安全规则 —— **成立**

- `git diff --stat c9c106a..051789a -- src/capture/` = **空**；逐提交核 `26fd19f…051789a` 十个提交对 `src/capture/` 的改动文件数全部 = **0**（A 类与 capture-time 边界未被触碰）。
- `git diff c9c106a..051789a -- config/default-rules.json` 逐行：共 4 条规则被改，全部为**加介质 / 加头名**——KR03 pattern 增加 `x-?app-?key` 一条替代项（保留全部原替代项，无放松）；KR11/12/13 `mediums` 由 `[netBody,netUrl,storage]` 增 `+struct,+action,+html`。**四档动作语义全未变**（三条 hash 不变、无 mask/placeholder/value 改动），**无任何 pattern 放松**（无删除锚点/边界），`deviations` 由 2 条增至 4 条如实登记。
- 规则集合无增删：黄金快照 `复审锁⑧` 锁定 13 条键名规则 × 介质面双向（加/减都需显式更新）。
- `config/redaction-overrides.json` 仍缺省不存在（测试「术语纪律与规则装载」断言 `overridesFile=null`）。

---

## R6. A/B 边界仍成立 —— **成立（全部为我自己实测，非转述）**

`probe-e2e.js`（合成 run，生产入口 `runOrganize` 实跑）：

- **raw 只读（字节级）**：整理前后 `raw/` 全目录逐文件 sha256 + 文件集对比 → **完全一致**；另测试「幂等与只读」锁 manifest 不变。
- **B 类零明文**：analysis/ 18 文件全文扫描，5 个敏感值（会话/凭证/接口密钥/键名/手机号）+ 两个截断前缀 → **零命中**（`LEAKS: {}`）。
- **日志不含原值**：`log.json` 含原值 = **false**；且新增 fixture 与 consumer 测试均显式断言两次 pass 不重复记账。
- **rules.json 不含运行时秘密**：**false**（仅规则定义 + 指纹 + 同源登记）；
- **阳性对照**：raw 时间线含全部三个不透明随机串（`sess/tok/appkey: true`）→ 零明文断言有区分度；
- **where 三方对应**：10 条日志 `unresolved=0`，回查值含明文 = 0（含内联命中 `/payload/text/jsessionid` 与截断命中 `/payload/text` 两种形态实测可回查，见我复刻 fixture 的 `probe-fixture-log.js`：8 条全覆盖、0 unresolved）。

---

## R7. consumer contract test 有效性 —— **成立**

- **独立性**：`tests/redaction-consumer-contract.test.ts` 的 import 仅 10 处，全部为 node 内置 / `organize-cli` / `manifest` / `run-id` / `organize/redaction`；**无** `src/organize/evidence.ts`、**无** `src/verify/evidence-reachability.ts`（全文唯一提及是文件头注释说明「零引用」，无 import）。消费者逻辑（`minimalBundleConsumer`）在文件内自实现，产出 evidence 形态 ndjson 并自建 where 回查目录。✓
- **非恒真**：
  - P2「命中真实发生」断言 `log.some(/fields\/0\/value$/, KR12)`、`log.some(/headers\/x-app-key$/, KR03)` 与安全 pair 逐字节保持 —— 我的 RA/m1/m4/m5 变异分别让这两条 FAIL，证明有真实失败路径。
  - P3 where 全可回查 + 回查值无明文 —— m6 变异令其 FAIL（`where 必须可回查（修复前内联命中不可解析）`）。✓
  - P4 指纹三方相等 —— m1/m4/m5 下各自因日志条目缺失连带失败；m5 下 `B 类 analysis/ 全量文本零明文` 失败。✓
  - P6 阳性对照：**存在两处**，`rawText.includes(SESS) && rawText.includes(KEY)` 是实质对照（证明原始值确在 raw、缺席 analysis 有区分度）；同行 `('x'+SESS+'y').includes(SESS)` 一条为恒真式（只验证 `String.prototype.includes`），属冗余陪衬，不影响 P6 成立（见 R8-4）。
- **真能 FAIL**：我亲自再杀 3 次（RA/RB/m1 等）均命中该文件的 P1/P3/P6 断言；且其依赖的引擎接口在 c9c106a 上编译不过（tsc exit=2），说明它锁定的是修复后才存在的契约面。✓

---

## R8. 新发现（均为 NOTE 级，不阻塞本轮；其中 1、2 为本轮修复面之外、3 为覆盖盲点、4 为措辞问题）

1. **裸头名 `key` 明文穿透（真实可达，但超授权面、未登记）**：`headers: { key: '<不透明串>' }` 在 HEAD 与 c9c106a 上均 LEAK。KR03/KR04 不含裸 `key`（KR20 的 `key` 词根只登记 storage）。工单 10 netHeader 行只授权 KR01–KR05，故加入需 HITL/规则面决定；但当前**没有任何登记**把它列为已知边界（现有登记只覆盖三类编码变体等）。建议与三类编码变体并列登记为已知边界，或由 HITL 决定并入 KR03。
2. **VR04 的 `10/8` 分支不保网段（原型继承，掩码语义偏差）**：`10.20.30.40` 实测 → `*.40`（正则 `(?:10|…)\.\d{1,3}\.\d{1,3}` 在 10 分支少一段，匹配 `10.20.30`，最后一段 `.40` 未覆盖；mask 函数对 3 段值返回 `*`）。结果与登记口径「保留前两段网段（192.168.*.*）」相反：网段被抹掉、**末段 octet 反而保留**。`192.168.*.*` / `172.16.*.*` 分支正确。该 pattern 与原型 `rules-draft.json` VR04 逐字相同、c9c106a 起即如此，**非本轮引入**；票 15/16 测试只覆盖 192.168。属掩码语义偏差（非完整明文泄漏），建议登记或由 HITL 裁定修正 pattern。
3. **`fallbackMedium` 接线声明无独立回归锁（测试覆盖盲点）**：逐个移除 `src/organize/evidence.ts` 中 net-ws / body-digests / downloads 的 `fallbackMedium:'netBody'` 声明并跑「两个目标文件 + 票 16 证据包套件」：单独移除 body-digests → 51/51 全绿；单独移除 net-ws → 51/51 全绿；仅 downloads 被 textAuto 断言抓到（fail=1）。三者同时移除才由票 16 bullet5 `netBody 通道命中记账` 杀掉一轮。原因：KR11/12/13 介质面已含 `struct`，无论兜底通道取 netBody 还是 struct，键名规则都命中、零明文都成立——**当前实现正确（声明在位、日志介质归属正确 netBody），无泄漏**；但「WS 帧/body 副本按 netBody 通道判定」这条 schema 登记语义缺少独立判据，未来若规则面收窄（如 KR12 去 struct）会成倍放大风险。建议补一把锁：对 net-ws/body-digests 命中断言 `log.stats.byMedium.netBody` 归属（或断言其 where 的 medium 字段）。
4. **consumer 测试 P6 内的一条恒真断言**（`('x'+SESS+'y').includes(SESS)`）：纯语法级恒真，无扫描器语义；建议删去或替换为「对 analysis 输出注入原值必须命中」的实质对照。P6 整体因另一条 raw 对照而成立。
5. **m3 变异杀伤点与直觉不符**（已在 R3 记录）：禁 JSON 递归后零明文断言不再失败（内联扫描兜底），只杀「重编码」格式断言——非缺陷，属纵深防御结果；后续文案引用变异自证时宜精确表述。

---

## 附 A. 我实际执行过的变异列表与结果

| # | 变异 | 文件/位置 | 失败点 | 结果 |
|---|---|---|---|---|
| 1 | RA_headerscope（我设计）| dist redaction.js `headerScope` 靶层关闭 | 最小 fixture 头名 KR03 / consumer P1 / P6 | 杀 |
| 2 | RB_trunctail（我设计）| dist redaction.js 截断收尾 replace 删除 | 最小 fixture 截断 / consumer P1 | 杀 |
| 3 | m1_pair_aware（仓库 6 组之 1）| dist redaction.js pairName→null | fixture KR12 pair + consumer P1/P6 | 杀 |
| 4 | m2_inline_scan（之 2）| dist redaction.js 内联扫描旁路 | fixture/consumer 截断形态 | 杀 |
| 5 | m3_json_recursion（之 3）| dist redaction.js parse 分支禁用 | fixture 完整 JSON 重编码格式 | 杀 |
| 6 | m4_kr12_mediums（之 4）| config 副本 KR12 介质回退 | fixture pair + consumer P1/P6 | 杀 |
| 7 | m5_kr03_appkey（之 5）| config 副本 KR03 去 x-app-key | fixture 头名 + consumer P1/P6 | 杀 |
| 8 | m6_where_descent（之 6）| dist redaction.js where 字符串下钻禁用 | fixture/consumer where 回查 | 杀 |
| 9 | seam-mutation net-ws fallbackMedium 移除 | dist evidence.js | 无（见 R8-3）| 未杀（覆盖盲点，另单列）|
| 10 | seam-mutation body-digests fallbackMedium 移除 | dist evidence.js | 无 | 未杀（同上）|
| 11 | seam-mutation downloads fallbackMedium 移除 | dist evidence.js | textAuto 声明 | 杀（1 条）|
| 12 | seam-mutation 三者同时移除 | dist evidence.js | bullet5 netBody 记账 + textAuto | 杀（2 条）|

全部变异（含未杀者）均在 finally 中字节级复原并经 sha256 复核（全部 `restored byte-identical: true`）。变异均发生在隔离 worktree `D:/development/recov15-head`，主仓 dist/config 未触碰。

## 附 B. 我修改过的文件清单

- 隔离 worktree（仅沙箱内，未入库）：`D:/development/recov15-review/`（c9c106a 检出 + 构建；测试拷贝已 `git checkout --` 复原）、`D:/development/recov15-head/`（051789a 检出 + 构建；仅 dist/config 副本被变异脚本临时改写并复原）。
- 沙箱外、非主仓：`D:/development/recov15-review-probe/`（我自写探针与变异脚本：`probe-recovery.js`、`probe-e2e.js`、`probe-e2e2.js`、`probe-extra.js`、`probe-extra-orig.js`、`probe-ip.js`、`probe-action-input.js`、`probe-fixture-log.js`、`mutate-review.js`、`mutate-all.js`、`probe-mutation.js`、`seam-mutation.js`、`seam-mutation3.js`、`seam-mutation4.js`、`seam-all-three.js`、`mutate-repo.js`）。
- 主仓内仅新增 scratch 报告目录：`D:/development/网页采集/.scratch/recov15-review/REPORT.md`（scratch 不入库）。
- **主仓 `src/`、`config/`、`tests/`、`dist/`、工作树：零改动**（见附 C）。

## 附 C. 收尾自查（主仓清洁性）

- `git status --short`：仅既有未跟踪项（`.scratch/*` 若干，含本报告目录；`dist/` 被 .gitignore 忽略），**无我造成的未预期改动**；`git status --porcelain | grep -v '^?? .scratch'` = 空。
- `dist/src/organize/redaction.js` sha256 在复核前后同为 `58d3381be2571db095ee6e3ed21b11e05422058728910354def58180f7dabff4`（未被写）。
- 两个隔离 worktree 的 node_modules junction 已先删后 remove（先 `fs.unlinkSync` junction，再 `git worktree remove`），主仓依赖未被穿透。

---

## 结论

`051789a` 的 corrective patch **真实且充分**：缺陷链在 HEAD 上全部关闭、在 c9c106a 上全部可复现；新回归（最小 fixture + 独立消费者契约测试）经我 8 组变异（2 自设计 + 6 复跑）验证均能杀死对应机制变异，未见放水或恒真断言（仅 P6 一条冗余恒真式）；修复全部落在工单 10 授权面内，KR11/12/13 struct 介质与矩阵字面的张力、以及各残余边界仍如实登记待 HITL 追认；`src/capture/**` 零触碰、四档动作语义与 pattern 无放松、A/B 边界（raw 只读、B 类零明文、日志无原值、rules.json 无运行时秘密）经独立实测全部成立。

**判定：T15 RECOVERY PASS**。R8 五项新发现（裸 `key` 头名边界未登记、VR04 10/8 掩码语义偏差、fallbackMedium 接线缺独立锁、P6 一条恒真式、m3 杀伤点措辞）建议作为 NOTES 转登到 PROGRESS / schema，无需阻塞本轮。
