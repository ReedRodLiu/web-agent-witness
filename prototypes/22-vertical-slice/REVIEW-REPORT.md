# Ticket 22 独立审查报告（Standards + Spec 双轴）

> 审查角色：独立审查子代理（只读，不修改任何被审文件；本文件为唯一新增产物）
> 审查对象：Ticket 22 Vertical Slice 放行闸（主 run `run-2026-09-10T11-17-39-0aaa` + A10 独立 run + 辅靶场 saucedemo run + 盲读答卷）
> 审查日期：2026-09-10 ｜ 工作目录：`D:\development\网页采集`
> 纪律：结论必须由证据支撑；无法判定即写明；区分「harness/接线缺陷」与「设计/契约缺陷」。

---

## 1. 结论

**Ticket 22 = FAIL（放行闸未通过）。**

一句话理由：**执行方声称 A1–A12 全 PASS，但其中「外发包自包含」这条硬断言经独立复算实为 FAIL** —— 可外发 `bundle/analysis/` 内有 **1 个动作 seq（21，submit）在包内不存在，却被 flows / correlation / endpoints 共 5 处引用**（另有 `change`/`submit` 两种动作行、`action.note` 行被整体丢弃），违反 ADR-0003 判据与验收清单 §2.10 判据⑦「悬空 seq 指针数 = 0」，并直接击穿 plan §1 命题 P3；据此盲读 Q6/Q7 出现 2 项实质偏差（>1）且 Q3 无法判定，放行线「实质偏差 ≤1 且硬断言全过」不成立。

> 需要强调：**P4 零明文、P5 下载、P6 结果态、P8 崩溃兜底这几项是真通过**（我独立复算一致）。FAIL 不是「整体翻车」，而是「一个被断言盲区掩盖的真悬空 + 一个未做的最小连线修复」。

---

## 2. 独立复算结果（我亲自算 vs 执行方）

方法：自写 node 脚本直接读 run 目录字节/JSON，**不运行执行方的 `assert-a1-a12.js`**。

| 断言 | 执行方数值 | 我的独立复算 | 结论 |
|---|---|---|---|
| A1 raw 零明文 | 14 文本/10 二进制；password/jwt/jwt_signature/session_cookie/api_key 命中 0 | 24 文件、14 文本/10 二进制；**5 个合成秘密原值 + JWT 头片段 `eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0` 命中全 0** | **一致 PASS** |
| A1 业务字段反证 | 订单号 39 / 客户名 18 / 金额 14 | 39 / 18 / 14 | **一致 PASS** |
| A2 analysis 零明文 | analysis 7 文件 / bundle 26 文件，命中 0 | analysis 7 文件；bundle/analysis 34 文件（26 文本/8 二进制），命中 0 | **一致 PASS** |
| A3 证据可达（**外发**） | 「悬空 0」PASS | **evidencePack 类引用确实 0 悬空；但 flows/correlation/endpoints 里另有 1 个 seq（21）在包内不存在，被 5 处引用 → 我判定 FAIL** | **不一致：应 FAIL** |
| A4 seq 单调 | 84 行、坏 JSON 0、严格 1..N、ref 19 悬空 0、首 meta.session 末 meta.seal | 84 行、坏 0、严格 1..N、ref 19 悬空 0、首 `meta.session` 末 `meta.seal` | **一致 PASS** |
| A5 视频 | 1 段、间隔 0ms、span 21325ms、session 21747ms、覆盖 98.1%、662493B | seg1 startMs=1789039060443 endMs=1789039081768，span 21325；seal−首行=21747；98.1%；文件 662493B | **一致 PASS** |
| A6 下载回指 | 2 行、triggerSeq 53→click、requestSeq 54→net.request、finished、size 136 | seq53=click 导出、seq54=net.request、state started(seq56)/finished(seq57)、size 136、magic `44454d4f5f4558504f525409`="DEMO_EXPORT\t" | **一致 PASS** |
| A8 seal 自洽 | seal seq84、count83=84−1、末行、organize ok、zip 存在 | 完全一致（zip 388403B、bundle index 存在） | **一致 PASS** |
| A10 独立 run | 报告 §2 写 `08f7`/13 行；JSON 写 `2b6f`/14 行 | 两 run 均存在且均 `crash-recovered`/`seal-repaired-crash`；`08f7`=13 行、`2b6f`=14 行 | **执行方自身数值不一致（见 Standards-6）** |
| A11 业务字段仍在 | 39/18/14/备注 3 | 39/18/14；备注短语命中 3 | **一致 PASS** |
| A12 体积/耗时 | 整理 17ms、出包 1803ms、指纹 07b8ad113371c2b6 | 与 manifest 完全一致 | **一致（记录）** |

**复算差异**：唯一实质差异在 A3 —— 执行方的「悬空=0」只覆盖 `evidencePack`/`actionPack`/`reqPack` 三类字段，未覆盖 `flows.step.submit.seq`、`correlation.*.actionSeq`、`endpoints[].triggeredBy.actionSeq`；独立扫描下真实悬空引用 = 5 处（指向同一缺失 seq 21）。

---

## 3. Standards 轴问题清单

| # | 现象 | 依据 | 严重度 | 回指 |
|---|---|---|---|---|
| S1 | **A3「悬空=0」是断言盲区**：`assertEvidenceReachable` 只 gather `evidencePack`/`actionPack`/`reqPack`（14 脚本 93–96 行），不校验 flows 的 `submit.seq`、`actions{}` 计数、correlation/endpoints 的 `actionSeq`。实测包内 5 处 action seq 21 无法解析。 | ADR-0003 判据「每条结论两跳内可读到」；验收清单 §2.10 判据⑦「悬空 seq 指针数=0」 | **blocker** | 14 `assert-evidence-reachable.js` B 项；22 `assert-a1-a12.js` A3 |
| S2 | **A1/A3 复用既有脚本 → 断言与实现同源**：A1 cli 13、A3 cli 14，均非 22 自写；13/14 若漏检，22 必然漏检（A3 即实证）。A7/A8/A9 直接读同管线产出的 `flows.json`/`manifest.json` 自报字段（自证风险）。 | `/code-review` 自证标准 | major | 22 断言脚本 A3/A7/A8/A9 |
| S3 | **A5 存在「恒 N/A」逃逸口**：无视频段时 `pass=null`，汇总把 `pass!==null` 才计入 FAIL（510 行），故若视频降级，A5 不判 FAIL，release 仍可能「全过」。 | plan §4 A5 要求「成立」；§2.9 要求未启用须有降级声明 | major | 22 脚本 `runVideo`/汇总 |
| S4 | **A9「一键体验」只验机器自报字段**：`captureReady && status=sealed && organize=ok && export=ok` 全部读 manifest，无独立证据；且实际由 `run-session.js --demo-actions`（Playwright 自动驱动）完成，**未走 `start.cmd` 双击 / 无真人**。 | issue 22 硬断言「一键体验…含 Windows 双击路径」；§14「测试人员只人工操作一次」 | major（部分项未验证被写成 PASS） | 22 §3、§14；21 定案 |
| S5 | **盲读包无 `byActionSeq` 语义图例**：包内 20 处 `byActionSeq`（network 12 / page-states 8），但全包无一处说明它是「最近操作标注，非因果」，直接诱发盲读方把 `snap-00058 byActionSeq=53` 误读为因果锚点。 | 08 定案 / schema §4 追记（`byActionSeq` = 最近操作、非因果）；验收清单 §2.8 判据②要求「不出现已确认因果级」 | minor | 14 `evidence/index.json` navigation 段；08 词表 |
| S6 | **RUN-REPORT 数值与机器报告自相矛盾**：§1/§2 写 A10 = `08f7`/13 行，而 `a1-a12-report.json` = `2b6f`/14 行。说明报告未从最终机器输出回填。 | 执行方自报 | minor | `RUN-REPORT.md` §1/§2 A10 |
| S7 | **外发包残留宿主绝对路径**：`bundle/manifest.json` 的 `outRoot: "D:/development/网页采集/out"`、`bundle/analysis/verify-report.json` 的 A 项 detail 含完整 `D:\development\网页采集\out\...\evidence\index.json`。E 项正则只匹配 `raw/(blobs\|timeline\|meta\|logs)`，抓不到宿主路径。 | 21 定案「凡进包文字一律不含路径字面量」；ADR-0003 自包含精神 | minor | 21 出包清洗；14 E 项 |
| S8 | **A10 判据偏弱**：pass = organize exit0 && index 存在 && rows≥8；崩溃发生在 14/84 行（早期），产出的 analysis `identities=0 / steps=0`（空档），只证明「时间线可解析 + seal 补写」，未证明含快照/结构的中后段崩溃可恢复。 | P8「崩溃不毁档」 | minor | 22 脚本 `runKill9` |
| S9 | **A10 非字面 `kill -9`**：Windows 用 `taskkill /F /T`（等价 SIGKILL 级强杀），语义可接受但非 `kill -9` 字面。独立 run 属实、不污染主 run（目录隔离已核）。 | plan §4 A10 | note | 22 脚本 `runKill9` |

**未发现**：断言脚本本身不是「恒真/只打印不判定」——A1/A2/A4/A5/A6/A7/A8/A9/A10 均具备可 FAIL 的判定路径（仅 A12 为记录、A5 有 N/A 逃逸口）。这一点应予肯定。

---

## 4. Spec 轴逐条判分

### 4.1 P1–P8（plan §1）

| 命题 | 判定 | 依据 |
|---|---|---|
| P1 一次操作多路采集 | **PASS（机器口径）** | 单 run 同时落 action/net/snap+struct/video/console/storage；但「真人一次」未做（见 S4） |
| P2 外发包让无源 AI 讲明白 | **FAIL** | 盲读 Q6/Q7 实质偏差 2 项、Q3 无法判定（见 4.5） |
| P3 证据不悬空 | **FAIL** | 需 F1：包内 5 处 action seq 21 悬空 |
| P4 高危秘密零明文 | **PASS** | 我独立字节扫描 raw/analysis/bundle 全 0（含 JWT 头片段） |
| P5 下载完整记录 | **PASS** | download.record 2 行 + trigger/request 回指 + finished 136B 实证 |
| P6 结果态拍到 | **PASS** | snap46 why=after-response（valueChanged=1）；resultUnobserved=0 |
| P7 结束即出包 | **PASS（机器口径）** | run-session 单次调用完成 capture→organize→export；非人工双击 |
| P8 崩溃不毁档 | **PASS（带 note）** | A10：补 seal + organize ok + index 生成；但早期崩溃、空档、判据弱 |

### 4.2 A1–A12（plan §4）

A1 PASS｜A2 PASS｜**A3 FAIL（我推翻执行方的 PASS）**｜A4 PASS｜A5 PASS（N/A 逃逸口 note）｜A6 PASS｜A7 PASS（note：resultEvidence 指向登录 submit seq21 而非查询，查询步无 submit 行）｜A8 PASS｜A9 PASS（仅机器口径；真人/双击未验证）｜A10 PASS（note：判据弱、runId 报告不一致）｜A11 PASS｜A12 记录 N/A。

### 4.3 《开发计划》§14 十一条覆盖情况

| 条 | 覆盖 | 说明 |
|---|---|---|
| §14-① 起始页 | ✅ 覆盖 | 首行 meta.session + manifest.targetUrl 一致 |
| §14-② 页面顺序 | ⚠️ 部分 | 页面序列可读；但 pg-004 被标 `detail`（F4），且无一页一 Tab 快照 |
| §14-③ 点击/提交控件 | **❌ 外发侧不完整** | raw 全（含 change/submit/action.note）；**外发包丢了 change/submit/action.note 行**（F1） |
| §14-④ 页面当时什么样 | **❌ 未验证** | 无任何一方目视截图（F5）；review-checklist 结论栏为空「待人工复核」 |
| §14-⑤ 主要文字/组件 | ✅ 覆盖（结构树） | struct 9 个可解析，盲读 Q4 正确 |
| §14-⑥ 重要弹窗/状态 | ✅ 覆盖 | why 命中 dialog-open/close、expand-open、manual-save、after-response；important 无 skip |
| §14-⑦ 主要网络请求 | ✅ 覆盖 | 6 endpoint、status 200、timing 齐；WS 无 |
| §14-⑧ 操作-请求-结果对应 | ⚠️ 部分 | correlation 分级诚实（candidate-only）；但 chain1 锚在包内缺失的 action21 |
| §14-⑨ 视觉兜底（视频） | ✅ 覆盖 | 1 段 662493B、98.1% |
| §14-⑩ 敏感信息处理 | ✅ 覆盖（文本通道） | 三件齐备；零原值（我复算）；截图走人工复核 |
| §14-⑪ 未探索功能 | **❌ 未覆盖** | coverage.json **无 `discovery[]` / `reportView` 七类 / `runs[]`**（F2） |

### 4.4 Ticket 22 硬断言 + 附带复核

六个硬断言：① 零明文 **PASS**｜② 外发包自包含 **FAIL**｜③ 下载链路 **PASS**｜④ 结果态 **PASS**｜⑤ 一键体验 **部分验证/未证实真人路径**｜⑥ 崩溃兜底 **PASS**。
五个附带复核（iframe / canvas / WS-SSE / 多 run / 多标签）：**全部「未验证」**（RUN-REPORT §8.1 已如实声明；不将未验证计为 PASS，但即意味着本切片未完成这五项）。

### 4.5 盲读八问判分（独立判定）

| # | 问题 | 判定 | 依据 |
|---|---|---|---|
| Q1 | 访问了什么页面 | **正确**（附 F4 note） | path+title+h2 可重建 pg-001..005 |
| Q2 | 点击了什么 | **正确**（附 gap） | actions 可重建点击；但 submit/change 行缺失 |
| Q3 | 页面看起来怎样 | **无法判定** | 盲读模型无图像输入；执行方未目视；无视觉通道 |
| Q4 | 主要组件 | **正确** | struct 完整 |
| Q5 | 网络发生什么 | **正确** | network.ndjson 完整 |
| Q6 | 操作-结果关系 | **实质偏差** | chain1 动作端 seq21 在包内不存在；snap58 why/byActionSeq 语义无图例致误读 |
| Q7 | 证据在哪里 | **实质偏差** | 声称「悬空=0」，实测 5 处 action seq 悬空未被覆盖 |
| Q8 | 哪些未覆盖 | **正确（盲读增值）** | 且盲读方额外发现「关于」未访问、视图二无快照、ac-float 未声明 |

**实质偏差计数 = 2（Q6、Q7）**，加 Q3 无法判定 → plan §5「八问实质偏差 ≤1 项」**不满足**。

---

## 5. F1–F5 独立裁定

### F1（可外发证据包缺 submit/change）——**真缺陷，severity = major，构成 22 放行 blocker**
- **事实（我复算）**：`bundle/analysis/evidence/actions.ndjson` 仅 6 种 kind（page-open/nav/focus/input/click/route），缺 `change`(raw seq18)/`submit`(raw seq21)/`action.note`(raw seq78)。据此包内存在 **1 个不同 seq（21）被 5 处引用却无正文**：`flows.step2.submit.seq=21`、`correlation.forward[].actionSeq=21`（req22/req24 两条）、`correlation.chains[].actionSeq=21`、`endpoints /api/login triggeredBy.actionSeq=21`、`endpoints / triggeredBy.actionSeq=21`。另 `flows` 声明 `actions:{change:1,submit:1}` 无对应行。
- **根因**：14 `build-evidence.js:21` 的 `ACTION_KINDS` 白名单只列 8 个 kind（漏 change/submit/contextmenu/page-close/action.note）。14 的验证样本（baidu 211e）**恰好没有 submit/change**，故此潜伏缺陷在 14 未被暴露，22 的登录表单首次命中。
- **定性**：这是 **harness/接线缺陷**（消费白名单不全），**不是契约缺陷** —— schema §4 明确列 12 个 `action.*`，ADR-0003 要求全动作可复核。契约是对的，实现漏了。
- **是否 blocker**：**是**。它使「外发包自包含」硬断言在**实质上**（而非仅「未验证」）不成立：§2.10 判据⑦ 要求「悬空 seq 指针数=0」，实测 =5（唯一 seq 21）；ADR-0003 决策②「仅保留前者（不可达 raw seq）视为不合格」；plan §1 P3 直接失守。**不能判为「非 blocker」**。
- **回指**：14 `build-evidence.js` ACTION_KINDS（工单 14 Answer 第 1 条「必选=操作事件行」）；连带 09/23 `flows` 步级 `submit.seq`/`actions{}` 未生成 `evidencePack` 指针（14 `applyDoubleWrite` 只对 `snaps` 双写，409–412 行）。

### F2（coverage.json 缺 discovery[]/reportView/runs[]）——**真缺陷，severity = major（V1 §14-⑪ 缺口）**
- **事实**：`analysis/coverage.json` 与 `bundle/analysis/coverage.json` 均只有 09 骨架（stats/gaps/knownBlindSpots），**无 11 定案的 `discovery[]`、`reportView` 七类视图、`runs[]` 会话链**。09 管线 `src/` 无 `discovery/reportView` 实现；11 的扩展只在独立原型 `11-coverage-model/src/extract-coverage.js`，**从未接入 09/22 管线**。
- **定性**：**契约已定（11 resolved + schema additive 追记）但集成管线未接线** —— 正是 22 该抓的「接线处的洞」。属 V1 实现必须落地的缺口。
- **裁定**：违反 §14-⑪ 判据①「七类视图齐备」与 §2.11①；plan §6 的「多 run 补漏 / 五类转移」因未跑第二轮也**未验证**。**severity major**；对 22 的六条硬断言不直接构成 blocker（Q8 仍能用 gaps/knownBlindSpots 作答），但对 **V1 §14-⑪ 是 blocker**。
- **回指**：09 `build-archive.js`/coverage 输出；11 定案（discovery/reportView/runs）。**不要新开票**——在既有 09/11 接线内补。

### F3（snap-00058 byActionSeq=53 vs 关闭点击 51）——**不是数据缺陷；是「包内缺图例」导致的误读，severity = minor**
- **裁定**：按 08 定案 / schema §4 追记，`byActionSeq` 语义 = **「最近操作标注，非因果」**（capture 期到达序）。快照 58 settle 于 ts=...74548，其前最近动作为 seq53（导出点击）→ `byActionSeq=53` **符合定义，数据正确**。`correlation.reverse[snap58]=other/候选空` 也是诚实的（B 侧不做因果硬锚）。因此**盲读方的「错锚」是误读**。
- **但**：包内 20 处 `byActionSeq` **无任何释义**，外部 AI 必然误读为因果 → 这是 **14 evidence 包的图例缺口**，属 minor（非数据错，但与 §14-⑧/§2.8 判据②「不越级因果」的外部可理解性相关）。**回指** 14 `evidence/index.json` navigation；08 词表。

### F4（pg-003/pg-004 同 path 同 title，pg-004 标 detail）——**标签失准，severity = minor，非 22 blocker**
- **裁定**：pg-004 入边（前进）=1（←pg-003）、出边=0 → 按 09 冻结图论规则（`classify-pages.js:92`，`inn===1 && out===0 → detail`）**分类正确**。它其实是「查询后有结果的同一列表页」，标 `detail` 语义上误导（真正详情是 dialog 身份 pg-005）。
- **定性**：09 冻结规则的**已知语义边界**（页面分类是图论非业务语义），非 22 harness 错。影响：外部读者可能误判页面性质（Q1/Q4 的可读性扣分）。**minor**，回指 09 分类规则（冻结，V1 若改需谨慎）。
- **附带事实**：pg-003 与 pg-004 拆成两个身份是 09「身份独立于 URL」的正确行为。

### F5（无任何一方能真正「看」截图）——**真缺陷（未验证），severity = blocker-for-completion**
- **事实**：执行方（Automated GUI rehearsal）未做视觉判断；盲读方模型不支持图像输入（自报）；本审查模型同样不支持。8 张 PNG 仅经程序化像素统计（非视觉）。
- **裁定**：plan §5 Q3「页面看起来怎样（有截图证据支撑）」**未验证**；验收清单 §14-④ / §2.4②【T1】要求的「人工目视抽样 ≥3 张（起始页/重要态/结束前最后一屏）」**未执行**；`review-checklist.md` 状态「待人工复核」、复核结论栏为空 → **该外发包在视觉通道尚未获准外发**。
- **是否 blocker**：**是（对完成放行闸而言）**。不是链路 bug，而是**放行所依赖的一项人工判据从未发生**。需一个具视觉能力（或真人）的复核者补做目视抽样并回填清单；在此之前 Q3 只能记「无法判定」。

---

## 6. 是否存在被忽略的 FAIL

**有，共 4 处「被 PASS 话术掩盖或未登记」：**

1. **A3 外发证据可达** —— 执行方 PASS，实为 **FAIL**（F1，5 处悬空）。这是最严重、最需要立即纠错的一条。
2. **A9 一键体验** —— 记为 PASS，但实际是 Playwright 自动驱动的 `run-session.js`，**「start.cmd 双击 + 真人一次操作」路径未执行**；issue 22/§14 要求的人工路径未验证。
3. **§14-④ / §2.4②(T1) 截图目视** —— 未做，且未在断言中体现为 FAIL（A 系列不含视觉）；overall 结论不应给人「§14-④ 已过」的印象。
4. **§14-⑪ / §2.11 七类覆盖视图** —— coverage.json 缺 `discovery[]/reportView/runs[]`，RUN-REPORT 未提及此缺口，A 系列也未覆盖。

**已披露但仍是未完成项**（不算「被掩盖」，但计入放行未达）：辅靶场 `resultUnobserved=1`（document 型提交不在 19 白名单）、五项附带复核全未验证、`manifest.params/degrade[]` 未落、WS/SSE 帧级未实现、`review-checklist` 待人工复核。

---

## 7. 放行建议

**不可直接进 `/to-spec`。** 需先在**既有工单内**做最小修复并重跑 22（**不新开票**）。

### 最小修复清单（按优先级）

1. **[F1 · 必做 · blocker]** 修改 14 `build-evidence.js:21` 的 `ACTION_KINDS`：补齐 schema §4 全部 `action.*` 动作 kind（至少加 `change`、`submit`、`contextmenu`、`page-close`）并纳入 `action.note`；同时让 14 `applyDoubleWrite` 为 flows 步的 `submit.seq` / `actions{}` 生成可解析引用（或把 `submit.seq` 也纳入证据包）。**回指**：14 Answer 第 1/4 条 + schema §4 action.* 12 kind + ADR-0003 决策②。
2. **[断言盲区 · 必做 · blocker]** 扩展 14 `assert-evidence-reachable.js` 的 B 项 / 22 `runEvidence`：除 `evidencePack/actionPack/reqPack` 外，校验 `flows.step.submit.seq`、`correlation.*.actionSeq`、`endpoints[].triggeredBy.actionSeq` 均在包内可解析，且 `flows.step.actions{}` 计数与包内 action 行一致。**回指**：验收清单 §2.10 判据⑦ + ADR-0003。
3. **[F2 · 必做 · V1 contract]** 把 11 定案的 `discovery[] / reportView 七类 / runs[]` 接入 09 organize 输出（复用 `11-coverage-model/src/extract-coverage.js`），使 coverage.json 满足 §14-⑪/§2.11。**回指**：11 定案 + schema additive 追记（工单 11 条）。
4. **[F5 · 必做 · 不可脚本代答]** 由具视觉能力模型（或真人）目视抽样 ≥3 张（起始页 / 一个重要态 / 结束前最后一屏），回填 `review-checklist.md` 复核结论；补做 plan §5 Q3 判分。**回指**：§14-④ / §2.4② T1 / plan §5 Q3。
5. **[S7 · 应做]** 出包清洗扩展到宿主绝对路径：`manifest.outRoot`、`verify-report.json` check detail 不得含 `D:\...`；14 E 项正则扩到宿主盘符路径。**回指**：21 定案「凡进包文字不含路径字面量」+ 14 E 项。
6. **[S4/S6 · 应做]** 以**真人一次操作**（`start.cmd` 双击）重跑主靶场，或取得用户明确 sign-off 将 22 范围界定为「机制验证」，否则如实把「一键体验/人工一次」标为未验证；RUN-REPORT 数值与 `a1-a12-report.json` 对齐（A10 runId/行数）。
7. **[S3/S8 · 建议]** A5 去掉「无视频即 N/A 不判 FAIL」的逃逸口（未启用必须强制核 manifest 降级声明）；A10 改为在**含快照/结构的中后段**强杀。

### 修完后
- 重跑 `assert-a1-a12.js`（重新出 JSON）；
- **另起一个具视觉能力的干净子代理**重做盲读八问（不复用见过本次答卷的上下文）；
- 目标：真实悬空 = 0、Q3 可得视觉判分、coverage 七类齐备，方可宣告放行。

---

## 8. 诚实声明（我无法验证的部分）

1. **视觉**：我（本审查模型）**不支持图像输入**，无法「看」截图。F5 的裁定建立在「无任何一方具备视觉通道」这一事实上，而非我目视比对；我**不能**替任何人对画面内容判「一致/不一致」。
2. **真人 HITL 体验**：我无法复现真人双击 `start.cmd` 的操作体验与「无手工干预」的体感；只能核 manifest 机器字段。
3. **辅靶场 P2 盲读**：saucedemo run 未做盲读（执行方自认），我未补做；其 P2 结论 = 未验证。
4. **执行方 harness 的运行时行为**：我只读磁盘产物，未重跑主靶场采集（避免污染/耗时）；A10 的强杀过程为读 manifest+目录推断，未亲跑 `taskkill`。
5. **14 之外是否有其他消费端同样漏 kind**：我抽查了 14/09/23 与 22 接线，未穷举全部原型。
6. **`profile/` 目录**：为运行时浏览器 profile（21MB，已 gitignore），我扫描未发现合成秘密原值；但其内容（Cookie/History 等）属开发机残留，未逐文件审阅。

---

## 附：关键证据路径

- 主 run：`out/run-2026-09-10T11-17-39-0aaa/`（`raw/` 84 行、`analysis/`、`bundle/analysis/`、`bundle/manifest.json`、`a1-a12-report.json`）
- 悬空证据：`out/run-2026-09-10T11-17-39-0aaa/bundle/analysis/{flows.json,correlation.json,endpoints.json}` vs `.../evidence/actions.ndjson`
- 缺失动作行（raw 有、包内无）：raw `timeline.ndjson` seq18 `change` / seq21 `submit` / seq78 `action.note`
- coverage 缺口：`out/run-2026-09-10T11-17-39-0aaa/bundle/analysis/coverage.json`
- 未过目视清单：`out/run-2026-09-10T11-17-39-0aaa/bundle/analysis/redaction/review-checklist.md`
- 宿主路径泄漏：`bundle/manifest.json`（outRoot）、`bundle/analysis/verify-report.json`（A.evidence-index-exists detail）
- A10 两 run：`out/run-2026-09-10T11-18-09-08f7/`（13 行）、`out/run-2026-09-10T11-18-23-2b6f/`（14 行）
- 盲读来源包：`C:\Users\lyx37\AppData\Local\Temp\p22-blind-read\analysis\`（文件清单与 `bundle/analysis` 逐一相同）
- 14 根因：`.scratch/v1-roadmap/prototypes/14-evidence-bundle/build-evidence.js:21`
- 09 分类根因：`.scratch/v1-roadmap/prototypes/09-organize-pipeline/src/classify-pages.js:92`
- 11 未接线扩展：`.scratch/v1-roadmap/prototypes/11-coverage-model/src/extract-coverage.js`
