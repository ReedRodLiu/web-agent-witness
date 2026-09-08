# 14 可外发的脱敏证据包（sanitized evidence bundle）原型

工单：`.scratch/v1-roadmap/issues/14-exportable-evidence-bundle.md`。纯离线零依赖（Node 内置，CommonJS），plan-only 纪律：只产出定案素材与样例，**不是 V1 框架代码**。

## 运行

```bash
# 生成外发包样例（A 类 raw/ 与 09 原型只读，绝不写回）
node build-evidence.js "D:/development/网页采集/out/run-2026-09-06T00-20-57-211e" \
  "../09-organize-pipeline/samples/run-2026-09-06T00-20-57-211e/analysis" \
  --out ./out/bundle-211e/analysis
# 裁剪开关：--shots all|rep-important|reps  --structs all|reps  --ws-frames trunc|full|none  --ep-cap 8

# 自包含断言（可访问/自洽/两跳/零悬空/无 raw 实指/复核清单互认/脱敏完整性抽查/seqIndex 自洽）
node assert-evidence-reachable.js ./out/bundle-211e/analysis

# 体积占比
node measure-size.js ./out/bundle-211e/analysis

# 反向用例（需先 shell cp -r 克隆 bundle-211e 为 out/broken-fixture1 / broken-fixture2 / broken-fixture3，见文件头说明）
node negative-cases.js
```

## 布局定案草案（外发包 = analysis/ 整目录，可直接 zip）

```
analysis/
├── index.json            顶层入口（增强：selfContained:true + entries.evidence + evidence 声明 + redaction 声明）
├── pages/flows/endpoints/correlation/snapshots/coverage .json   六清单（additive 增强：evidencePack 双写）
├── evidence/             证据包（本票定案落点）
│   ├── index.json        证据包唯一入口（介质表 / 导航说明 / body 摘要形态示例 / seqIndex）
│   ├── actions.ndjson    操作事件行（必选）
│   ├── network.ndjson    网络元数据行（必选；url query 已过规则）
│   ├── net-ws.ndjson     WS 行（按需；payload 截断 200）
│   ├── body-digests.ndjson  body 摘要（按需；键结构 + 截断采样）
│   ├── page-states.ndjson   页面状态锚点行（必选；每 kept 快照）
│   ├── structs/          结构树副本（07 格式，文本过规则）
│   └── screenshots/      页面截图（视觉介质走人工复核）
└── redaction/            脱敏三件（10 形态；本样例为 14 补造，文件内有标注）
```

## 验证台账

- 外发包样例：`out/bundle-211e/analysis/`（默认档 7.15MB）+ 裁剪变体 `out/variant-*/`×4
- 六清单脱敏口径：六清单继承 09 样例（原标注「未脱敏、仅验证用」已保留于包内 index.json），URL 类字段（correlation.reqUrl / endpoints.endpoint+pathPattern，213 处）已在生成时补过 netUrl 通道脱敏；sugsid 由 14 内存补丁规则 KR12-P14 兜底（未改 10 文件，素材见演示报告附录）
- 自包含断言：5 个变体全 PASS（双写 1031 条引用零悬空 + 脱敏完整性抽查零命中）；反向用例 3/3 抓到
- 盲读：`盲读答卷.md`（八问 8/8，找证据打开 7 文件，≤2 跳；作者自模拟，建议子代理复跑）
- 体积：`演示报告.md`（截图 70.8% 为大头；10 分钟会话估算 2–3MB；tar.gz −32%）
