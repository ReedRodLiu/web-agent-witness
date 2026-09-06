# 09 整理管线原型（throwaway）

工单：`.scratch/v1-roadmap/issues/09-organize-pipeline.md`（Type: prototype）。纯离线管线（Node 内置零依赖，CommonJS），plan-only 纪律：只产出决策素材与 B 类样例，**不是 V1 框架代码**。

## 运行

```bash
node selftest.js                                   # fixture 确定性自测（56 断言，纯数据合成零 IO）
node src/organize.js ../../../out/run-2026-09-06T00-20-57-211e   # 对真实 run 跑管线
# 产物 → samples/<runId>/analysis/（绝不写回 run 目录，A 类 raw/ 只读）
```

## 五模块算法定案草案（供 HITL 拍板）

| 模块 | 文件 | 算法核心 |
|---|---|---|
| M1 快照去重 | `src/dedup-snapshots.js` | 跨时间贪心代表制分组：kept 快照按序，与已有组代表 sim ≥ IDENT_TH 归组，否则新组；**important 永不 slim**；被 slim 成员保留 seq 证据、B 类明细不展开（档案瘦身 ≠ 删数据，A 类不动）；灰区 [TH−0.02, TH) 观察留痕 |
| M2 页面归类 | `src/classify-pages.js` | 身份 = M1 组。dialog-state = struct.dialogOpen 硬信号；home = 首个内容页身份 ∪ 最大回归次数身份（一致→定案，不一致→并列候选）；module/detail = 身份转移图**前进边**（目标首次出现）图论特征：前进出边≥2 → module，前进入边=1 且前进出边=0 → detail；回归边与弹窗 overlay 单独记录不参与判据；URL 数字段归一仅作辅助输出（§7.3 不依赖 URL） |
| M3 流程整理 | `src/extract-flows.js` | 片段切分 = page-open（跨文档）∪ 相邻快照 gap > FLOW_GAP_MS（默认 300000）；路径步 = 身份变化；enterVia = 10s 内 nav/route 行；步内操作计数（60s 回看缓冲）；submit 步提交后身份未变 → resultUnobserved=1（F4+F5 显式暴露）；returnTo / return-home 标注 |
| M4 接口整理 | `src/organize-apis.js` | endpoint 组 key = method+host+pathPattern（数字段→{n}、UUID→{uuid}、hex≥16→{hash}）；参数形状 = query 键名频次（**值不展开，脱敏归 10**）；触发操作 = **直接复用 08 analyzeRun()** 的 fwd 结果（basis 词表：url-evidence > window > last-of-many，Δ≤300ms 候选因果）；WS 帧计数并列、无 payload 语义；**§7.5 红线自检：序列化键黑名单（purpose/use/usage/meaning/用途/语义/业务含义）零命中** |
| M5 档案组装 | `src/build-archive.js` | `analysis/` 布局：index.json（唯一入口）+ pages/flows/endpoints/correlation/snapshots/coverage 六清单；每条目带 evidence seq（04 Q9 契约）；coverage.gaps 暴露 resultUnobserved / 灰区对 / 无归因接口 / unclassified 页 |

## 参数与口径（已拍板 2026-09-06）

| 参数 | 默认值 | 状态 |
|---|---|---|
| IDENT_TH（身份阈值） | 0.92 | ✅ **冻结**（用户拍板：B 类身份组阈值，起点对齐 06 数字；struct 载体差异登记补样雾区「整理管线参数补样」） |
| FLOW_GAP_MS | 300000（5min） | ⚠️ 标「待补样」（随定案采纳，机制已锁门） |
| ENTER_NEAR_MS | 10000 | ⚠️ 标「待补样」（T26 正反构造覆盖机制） |
| STEP_ACTION_BACK_MS | 60000 | ⚠️ 标「待补样」 |
| path 归一规则 | {n}/{uuid}/{hash} | ✅ **定案**（{hash} 分支待真实样本命中） |

**对 06 公式的载体适配修订（用户拍板随定案，selftest T1d/T7 锁门）**：① nodes/textLen 双方均为 0 时取中性值 1（画布型页面真实场景）；② dialogOpen 不同的两快照 sim=0（弹窗开合=不同业务状态，弹窗身份独立成组）。

**与 06/08 的复用关系**：指纹公式 = 06 `start-capture.js similarity()` 逐式移植（特征来源改 struct 树）；归因 = 08 `analyze-attribution.js` `analyzeRun()` 直接 require，**未重写**。

## 已知边界（INFO）

1. struct 缺失的快照不参与身份比较（各自成组保守保留）；
2. 07 struct 护栏截断（maxTextTotal=4000）使 textLen 特征有上限失真（相对比较仍可比）；
3. 步内操作按时间窗归属（步首前 60s 缓冲），跨步长操作归属可能偏移（原型接受）；
4. M4 的 status/body 关联按 requestId 全表 find（O(n²)，原型期样本量可接受；V1 应建索引）；
5. important 快照同身份重复时明细仍全部展开（保守，不瘦身）；
6. B 类样例**未脱敏、仅验证用**（脱敏归工单 10）；
7. 流程「进入原因」的 10s 窗口与步操作 60s 缓冲为原型经验值，零样本校准（与 06/08 参数包同处置）。

## 验证台账

- fixture 自测：**56/56 PASS**（T1–T27 覆盖五模块；含反向用例：异 path 不归组 / important 不 slim / 灰区不归组 / struct 缺失自成组 / 无窗内动作不臆测 / §7.5 黑名单零命中 / home 判据分歧并列不硬选 / enterVia 三分支正反 / staleContent 归属与注记；时序敏感断言全部显式构造 ts——08 W 断言 flaky 教训落实）。独立双轴审查复跑一致（PASS WITH NON-BLOCKING NOTES，S1/S2/S3 修复已落地）。
- 真实样本实跑：见 `samples/`（a9ce saucedemo / 211e baidu / 7ed0 校准）+ LLM 盲读验证 `blind-read-verification.md`（可核对项零实质偏差、§7.5 红线盲读实证）+ 审查报告 `review-report.md`。
