# LLM 盲读答卷（仅读 B 类产物）

- 分析员身份：外部 AI 分析员（盲读验证实验）
- 唯一数据源：`analysis/` 目录下 7 个 JSON（index / pages / flows / endpoints / correlation / snapshots / coverage），runId `run-2026-09-06T00-20-57-211e`
- 未访问原网站、未读原始采集数据；档案未提供的信息一律标注「档案未提供」。

---

## Q1. 会话访问了哪些页面（身份）？

档案显示共 **5 个页面身份**（`pages.json` / `index.summary.pages.identities: 5`），归类统计为 `byCategory: {module: 2, detail: 3}`。注意：**没有任何页面 category 等于 "home"，也没有 "dialog-state"**（所有快照 `dialogOpen: false`，各页 `overlayOn: []` 均为空）。首页是通过独立字段标注的：`summary.home: "pg-001"`，依据 `pg-001.homeBy: ["first-content-page", "max-returns"]`。

| id | 路径 | 标题 | 出现次数 | 归类 | 备注 |
|----|------|------|------|------|------|
| pg-001 | `/` | 百度一下，你就知道 | 12（returns: 3） | module（homeCandidate: true，被 summary 标为 home） | 出边 → pg-002、pg-003 |
| pg-002 | `/s` | 百度热搜_百度搜索 | 3（returns: 2） | detail | 入边 ← pg-001 |
| pg-003 | `/s` | 深圳天气_百度搜索 | 2（returns: 1） | module | 出边 → pg-004、pg-005 |
| pg-004 | `/s` | 深圳天气_百度搜索 | 1（returns: 0） | detail | 与 pg-003 同标题同路径，但是独立身份（见灰区说明） |
| pg-005 | `/s` | 深圳天气 明天_百度搜索 | 2（returns: 0） | detail | 入边 ← pg-003 |

**无法归类的页面**：档案明确说没有——`coverage.gaps.unclassifiedPages: []`（空数组）。
**值得注意的灰区**：`snapshots.greyZone` 与 `coverage.gaps.greyZonePairs` 均记录了一对 `a: 2433, b: 2449, sim: 0.918`（即 pg-003 与 pg-004 的代表快照），相似度 0.918 恰好低于阈值 `identTh: 0.92`，因此被保守地拆成两个身份。换言之，pg-004 是否真的是独立页面，档案自己也是存疑的。

---

## Q2. 主要操作流程（flows）

总量：`flows.summary` = 9 个片段（segment）、13 步（step）、`resultUnobserved: 0`。

**能复述的完整多步片段（segment 5，唯一含「返回」标注的片段）**：

> pg-001（idx1，enterVia: interaction，快照 1313）→ pg-002（idx2，enterVia: interaction，快照 1493）→ pg-001（idx3，enterVia: nav，快照 1642–1644）

- 第 3 步是**返回步**：`returnTo: 1`，`stepLabel: "return-home"`（即从 pg-002 返回 pg-001）。
- 全程 `submit: null` —— **档案中没有任何一步有提交（submit）动作**；`index.summary.flows.resultUnobserved: 0`，所以**没有任何一步被标注「提交后未见独立结果态快照」**（`coverage.gaps.resultUnobserved` 也是空数组）。
- segment 4 是在 pg-001 上的一段输入操作：`actions: {key: 2, paste: 1, input: 1, click: 1}`，但没有形成页面跳转，也无 submit。
- segment 9：pg-004（快照 2449）→ pg-003（快照 2458，actions: {click: 1}）→ pg-005（快照 2596–2605，enterVia: route）。此片段无 returnTo，无 submit。
- 页面级返回边见 `pages.summary.returnEdges`：pg-002→pg-001 ×3、pg-004→pg-003 ×1（另有两条 pg-001↔pg-002 方向的记录，详见 Q6 疑问）。

---

## Q3. 调用量最大的前 5 个接口

按 `endpoints.calls` 排序（212 个接口共 1067 次请求，见 `index.summary.apis`）：

| # | 接口（method+host+path） | calls | resourceType | triggeredBy / causality（按档案复述） | attributed |
|---|---|---|---|---|---|
| 1 | GET mbd.baidu.com/ztbox | 47 | image | **无触发操作标注**（triggeredBy: []） | none |
| 2 | POST mbd.baidu.com/ztbox | 33 | ping | **无触发操作标注**（triggeredBy: []） | none |
| 3 | GET www.baidu.com/sugrec | 26 | xhr | 6 条候选：focus[textarea#chat-textarea.chat-input-textar]（window, 7ms, candidate）、click[点击一下，了解更多]（window, 1077ms, time-adjacency-only）、paste[吉达国民辟谣布拉斯涉腐]（last-of-many, 21ms, candidate）、key（last-of-many, 3ms, candidate）、click[html]（window, 1479ms, time-adjacency-only）、click[吉达国民辟谣布拉斯涉腐]（last-of-many, −6ms, candidate） | candidate-causality |
| 4 | GET www.baidu.com/s | 15 | xhr + document | 2 条：paste[吉达国民辟谣布拉斯涉腐]（last-of-many, 20ms, candidate）、click[html]（window, 1250ms, time-adjacency-only） | candidate-causality |
| 5 | 并列 12 次，档案顺序第一个为 GET www.baidu.com/img/flexible/logo/pc/result.png | 12 | image | **无触发操作标注**（triggeredBy: []） | none |

第 5 名说明：`calls: 12` 有多个并列接口（result.png / result@2.png / peak-result.png / hectorstatic…js / gips2…png），档案未给出打破并列的次序字段，以上按 endpoints.json 的列出顺序取第一个。

另注：绝大多数接口（包括前两名 ztbox）`statusDist` 全为 `"unknown"`——HTTP 响应状态码未被归档为已知值。

---

## Q4. 档案明确说「不知道 / 缺失 / 未观察」的信息（≥3 条）

1. **接口归因缺失（attributed=none）**：`coverage.gaps.unattributedEndpoints` 列出了约 200 个无触发归因的接口，调用量前两名 GET/POST mbd.baidu.com/ztbox（47+33 次）都在其中，endpoints 里对应 `attributed: "none"`。1067 次请求中仅 20 次有归因（`index.summary.apis.attributedRequests: 20`）。
2. **身份判定灰区**：`coverage.gaps.greyZonePairs: [{a: 2433, b: 2449, sim: 0.918}]`——pg-003 与 pg-004 是否同一页面身份，档案自己不确定（0.918 低于阈值 0.92）。
3. **HTTP 状态未知**：几乎所有接口的 `statusDist` 只含 `"unknown"`（如 ztbox GET 47 次全是 unknown），即响应状态未被观察/未归档。
4. **knownBlindSpots（coverage.json 明列 4 条）**：
   - struct 缺失的快照不参与身份比较（各自成组保守保留）；
   - struct 护栏截断（maxTextTotal=4000）使 textLen 特征有上限失真；
   - 重要态快照永不 slim，但同身份重复 important 明细仍展开；
   - WS 只做帧级时间线并列与计数，无 payload 语义。
5. **因果仅到候选级**：`correlation.vocabulary` 明言 "candidate-causality only … 无已确认因果级"；20 条 forward 关联中多条 `causality: "time-adjacency-only"`（仅时间邻近，非因果）。
6. 首页候选之外无备选：`homeCandidates: []`（这条是「无候选」而非缺失，列出供参考）。

---

## Q5. 能否从档案读出某个接口的「业务用途」？

**结论：档案没有提供任何接口业务用途字段，不能直接读出；但通过结构字段可做有限的弱推断。**

- **依据（档案如何约束这一点）**：endpoints.json 每条记录只有 `method / host / pathPattern / resourceTypes / calls / statusDist / paramKeys / bodyRequests / firstTs / lastTs / triggeredBy / attributed / evidence` 这类结构化字段，**没有 description / purpose / semantic 字段**；index.json 的 vocabulary 也声明页面归类判据是「图论与硬信号判据，**非业务语义**」。
- **弱推断示例（明示为推断、非档案陈述）**：GET www.baidu.com/sugrec 的 `paramKeys` 含 `wd / p / sugmode / his / pre` 等，`resourceTypes: ["xhr"]`，`triggeredBy` 全部是输入框相关动作（focus[textarea#chat-textarea…] 、paste、key），因此它**疑似**「输入联想/搜索建议」类接口；GET www.baidu.com/s 的 paramKeys 含 `wd / oq / rsv_* / tn` 且 resourceTypes 含 document，**疑似**搜索结果页请求。但这是我从字段组合做出的猜测，档案本身未做此断言。

---

## Q6. 困惑 / 无法理解的字段与表述

1. **pg-001 的 category 是 "module"，但又被标为 home**（`summary.home: "pg-001"`，`homeCandidate: true`）。「home」到底是不是 category 体系（home/module/detail/dialog-state/unclassified）中的一员？还是独立叠加标注？档案未明说，与 vocabulary 列举的五分类似乎不一致。
2. **returnEdges 里出现 pg-001 → pg-002 两条**（pages.summary.returnEdges 第 2、4 条），方向与 forwardEdges（pg-001→pg-002）相同却计入「返回边」，判据是什么未解释。
3. **flows 分片很碎**：9 个片段中 7 个只有 1 步且 `startTs == endTs`；segment 7（pg-001，快照 2178）与 segment 8（pg-003，enterVia: "route"）之间看不到连接关系，pg-003 是如何从 pg-001 到达的，档案未给出跨片段衔接说明。
4. **负 deltaMs 的因果**：correlation.forward 中 `reqSeq 1154 ← actionSeq 1239, deltaMs: −109, causality: "candidate"`，以及 sugrec 的 `click[…] deltaMs: −6`——请求发生在动作之前却是「候选因果」，负值的语义档案未解释。
5. **`statusDist` 恒为 `{"unknown": N}`**：这是采集器没拿到状态码，还是有意不记录？未说明。
6. **endpoint 模板混入具体值**：`GET https://www.baidu.com/{uuid}`（calls: 1）的 pathPattern 是占位符，而其他 pathPattern 都是具体路径，两种口径混在同一字段里。
7. **correlation.chains 的 `complete: 0`、`respStatus: null`**：0 代表什么（未完成？未判定？）未定义。
8. **内部工单/文档编号引用**：index.json redaction「脱敏归工单 10」、vocabulary「08 定案」、snapshots carrierNote「struct-v0.1（06 活 DOM 口径移植）」——对外部读者而言这些编号指向的规范不可见，只能当作黑话。
9. **slimmed 语义**：vocabulary 说「slimmed=成员 B 类不展开详情（important 永不 slim）」，但 pg-002 的 3 个成员 `important: false` 却有两个 `slimmed: true`，而 pg-001 的 slimmed 成员全是 `important: false`——slim 与 important 的组合规则表述与数据对得上，但「slim 后到底丢了什么」在 B 类里无从知晓。

---

*答卷完。以上所有结论仅基于 7 个 B 类 JSON 文件的字段值。*
