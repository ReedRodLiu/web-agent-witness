# 14: M4 接口整理与关联模型（08 双向归因）

**What to build:** 外部 AI 能看到"这次一共调用过哪几类接口"（同类请求收敛成一组、参数只给键名不展开值），以及"哪个操作引发了哪个请求、哪个页面变化背后是哪个响应"——但措辞只到"候选因果"，绝不出现"已确认"。

**Blocked by:** 12（整理骨架与 M1/M2）、04（网络采集通道）

**Status:** ready-for-agent

**来源:** Spec §Implementation Decisions 3（M4 + 08 关联）；工单 08（Q1/Q2/Q3 定案，候选因果词表）、09（M4）。

- [ ] M4 path 归一三规则生效：`{n}` / `{uuid}` / `{hash}`；同类请求收敛为一组
- [ ] 参数**只记键名**，值不展开；序列化键黑名单内建自检零命中
- [ ] 正向归因 = 白名单（`xhr` / `fetch` / `document`）+ 时间窗（`PRE_MS=150` / `POST_MS=1500`）取最近动作；basis 三档 `url-evidence` > `window` > `last-of-many`
- [ ] Δ ≤ 300ms 才算候选因果；Δ > 300ms **只标时间邻近**
- [ ] 反向关联窗口 = （前 kept 快照, 本快照]，分类 `single` / `multi:N`（**列出全部候选、不替分析方选主**）/ `ws` / `other`；`manual-save` 与 `submit-before` 不参与
- [ ] 产出 `endpoints.json` 与 `correlation.json`，每条带 `evidence` seq
- [ ] 因果词表只含候选强度分级，**不出现"已确认因果"级**；接口用途不臆测（§7.5 红线）
- [ ] WS 深度按帧级并列 + `src` 标注，不做 payload 语义关联
- [ ] 归因参数误判优先查参数而非改机制（PRE/POST/300ms 属「待补样」，不得在本票内擅改）
