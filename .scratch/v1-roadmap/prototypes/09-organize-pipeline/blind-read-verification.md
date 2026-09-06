# LLM 盲读验证报告（09 整理管线 · B 类档案可理解性）

- 验证方式：两个干净子代理分别盲读 211e / a9ce 的 B 类产物（各 7 个 JSON），固定问卷作答；主会话持 A 类截图与 timeline 真值逐项对照。
- 盲读边界执行：两份答卷均声明未读原始数据/截图/源码、未联网；答卷仅引用 B 类字段值（已抽查其引用的字段名与数值，全部真实存在）。
- 答卷原件：`samples/run-2026-09-06T00-20-57-211e/blind-read-answers.md`、`samples/run-2026-09-05T11-04-04-a9ce/blind-read-answers.md`。

## 一、可核对项对照（主会话真值 ← 截图/timeline，盲读 ← 仅 B 类 JSON）

### 211e（baidu 实操）

| 核对项 | 真值（A 类截图 + timeline） | 盲读答卷 | 判定 |
|---|---|---|---|
| 页面身份数 | 5（首页 12 次 / 热搜 3 / 深圳天气搜索 2+1 / 明天 2） | 5，逐页 occurrences 全对 | ✅ 零偏差 |
| 首页判定 | pg-001 双判据一致（首个内容页 + 回归最多） | home=pg-001，homeBy 两判据复述准确 | ✅ |
| 灰区存疑 | pg-003/pg-004 sim=0.918 拆分 | 指出「档案自己存疑」并给出精确数值 | ✅ |
| 流程结构 | 首页⇄热搜往返、首页输入（key/paste/input）、深圳天气结果页、明天变体 | seg5 复述含 return-home 步；seg4 输入动作计数全对；submit=0 如实报告 | ✅ |
| Top 接口 | ztbox 47/33、sugrec 26、/s 15 | 全对，含 causality 分级（candidate / time-adjacency-only）逐条复述 | ✅ |
| 无归因接口 | 212 中 ~192 个 attributed=none | 如实复述并引用 coverage.gaps | ✅ |

### a9ce（saucedemo GUI live）

| 核对项 | 真值 | 盲读答卷 | 判定 |
|---|---|---|---|
| 页面身份 | 5：登录页三分身（干净 6 / 滞后 17+56 / 错误 banner 27+36）+ inventory 4 次 + cart 1 次 | 5 身份、路径与 occurrences 全对；指出「同 path 同 title 分三身份无法复核依据」（Q6-2，见改进点） | ✅ |
| 首页判定 | 并列候选（pg-001 first-content / pg-003 max-returns） | 「不是定案，是并列候选」+ 两判据归属复述准确 | ✅ |
| 流程 | 5 段 9 步：入口→登录提交→错误页重登→inventory→cart→返回→manual-save | 5 段 9 步逐步复述全对（含 submit.seq=35、resultUnobserved=1、片段 4 第 4 步 returnTo=1） | ✅ |
| 弹窗态 | 无（dialogOpen 全 false） | 0 个，引用 snapshots/pages 双源 | ✅ |
| endpoints=0 | 07 run 无网络采集 | 如实报告「档案未提供原因」 | ✅ |
| 平台理解 | Swag Labs 电商演示站（截图：登录/商品列表/购物车） | 「档案明确写了 Swag Labs + inventory/cart 路径」；电商推断**显式标注为自行推测**；商品内容「无法从档案得知」 | ✅ |

## 二、「不能得知」与格式边界对应性（反幻觉检查）

- 211e Q5：接口用途——档案无用途字段 → 盲读明确「不能直接读出」，弱推断示例**逐条标注为猜测**（sugrec 疑似联想接口）。
- a9ce Q5：商品内容/提交内容——B 类不含正文文本 → 「无法从档案得知」。
- 无一处把推测伪装成档案陈述；无一处编造不存在的字段值。

## 三、§7.5 红线抽查结论

1. endpoints/correlation 产物键黑名单（purpose/use/usage/meaning/用途/语义/业务含义）零命中（selftest T18a 锁门 + 211e 实跑 bannedKeyHits=[]）。
2. 盲读者无法从档案直接读出任何「接口用途」——红线有效性由盲读实证。
3. 触发操作标注全部带候选因果分级（candidate / time-adjacency-only），盲读复述未出现「确认因果」表述。

## 四、盲读暴露的改进点（登记，不阻塞 resolve）

1. **B 类字段释义自包含**：staleContent / returnTo / complete / 负 deltaMs（动作晚于请求起点的 PRE 容忍窗，08 词表）在 B 类产物内无解释——V1 应在 index.json 携带字段释义表（盲读 Q6 高频困惑源）；
2. **通道未启用/无数据的原因说明**：a9ce endpoints=0 无解释——V1 coverage 应从 manifest 引用通道降级信息；
3. **内部编号黑话**（工单 10 / 08 定案 / 06 口径）：对外部读者不可见——V1 外发措辞应减少内部编号依赖或加附录；
4. **returnEdges 方向语义**（目标已见即回归，与方向无关）：产物正确但无解释，归改进点 1；
5. 211e 分片碎（7/9 片段单步）：edit-enter/exit 快照密集所致，属 06 触发节奏与 09 切片粒度的联合行为，观察数据已留痕。

## 五、结论

**盲读验证 PASS**：可核对项零实质偏差；「不能得知」均对应格式边界而非幻觉；§7.5 红线经盲读实证有效；B 类档案达到「无原系统可理解」的工单验证标准（页面/流程/接口三层均可独立复述，缺失信息档案自我声明）。
