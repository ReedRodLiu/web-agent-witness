# ADR-0002: 采集期高危秘密源头阻断（capture-time secret suppression）

- 状态：Accepted（2026-09-06，Post-Wayfinder Roadmap Audit 提出；修订 ADR-0001/Schema F1 的部分语义）
- 背景：
  - 用户于 2026-09-06 明确新的安全边界（优先级高于此前未经实质确认的技术选择）：
    > 密码、Authorization、Cookie、Session Secret、Token、API Key、明确的 Secret 等高危秘密，不允许先采进 raw 再事后脱敏。这些内容必须在 capture 入口处就避免明文落盘。
  - 既有定案与之冲突：工单 10 定案「脱敏发生在整理期 B 类侧，**A 类 raw 不改动**」；ADR-0001 第 6 条与 Schema V0.1 F1 把 A 类定义为「原始、未脱敏、绝不外发」；工单 01 的 capture 期掩码**仅覆盖密码类型输入框**，网络 header / URL query / body / Storage / Console 一律原值落盘。
  - 「绝不外发」是纪律，不是技术保证：只要明文先落盘一次，就多一个泄漏面（误拷、误同步、日志回收、备份）。
- 决策：
  1. **区分两个概念，不许混用**：
     - **capture-time secret suppression**（本 ADR）：采集期、写盘之前，对**高危秘密类目**（密码 / Authorization / Cookie / Set-Cookie / Session Secret / Token / API Key / 明确的 Secret，含 JWT、Bearer、Access Key 等形态）**原值永不写盘**，只落不可逆指纹（`sha256:前8`，同值同指纹）与形态标签；
     - **export-time redaction**（工单 10 已定案，不变）：整理期对**全部敏感字段**（含普通业务字段）按四档动作 drop/placeholder/hash/mask 处理，产出 B 类。
  2. **修订 A 类语义（additive 例外，不动 F1 其余部分）**：A 类仍为「仅内网、不外发、原始事实」，但**不再是"任意值的原值都在"**——高危秘密类目在 A 类中也只以指纹形态存在。F1 的目录语义、外发边界、runId 独立性均不变。
  3. **视觉介质的适用边界（明确写出，不回避）**：截图与视频**无法**在采集入口判定是否含秘密（自动 OCR/打码不在 V1 范围）→ 沿用 10 的「外传前人工复核清单」；本要求对视觉通道的落地形态是"命中标记 + 复核"，不是 capture-time 抹除。该边界随 ADR 一并记录，避免被误读为"已全域阻断"。
  4. **规则来源**：直接复用 10 的规则三件套（内置默认库 + 用户覆盖 + run 快照），只是调用时机提前到 capture 期；capture 期至少覆盖 header 名、URL query 键名、键名规则与高置信值形态（JWT/Bearer/长 hex/已知前缀），body 的扫描深度与误伤率由工单 13 实测定案。
  5. **关联语义必须保留**：指纹采用「同值同指纹」方案，保证"同一凭证跨请求/跨介质出现"这一关联信息不丢失（否则 08 的跨请求关联与 10 的台账三方对应会被削弱）。
- 后果：
  - 必须新增工单 13（拦截点、命中判据、落地形态、误伤率、性能实测）并在 /implement 前完成验证；
  - Schema V0.1 需 additive 追记（A 类字段的值形态：高危秘密只落指纹）；工单 10 的介质矩阵「A 类不改动」表述需按本 ADR 收窄；
  - 验收清单 §2.10 需追加一条硬断言：**对 raw 的全量字节扫描，高危秘密原值命中数 = 0**（现有判据只扫 B 类，不够）；
  - 若实验证明 capture 期全量 body 扫描代价过大，允许**收窄范围**（例如 header/url 强拦、body 仅键名与高置信形态），但收窄必须由工单 13 的实测数据支持并回写本 ADR，不得由实现方自行决定。

## 工单 13 实测回写（2026-09-06，原型定案）

工单 13 原型实验完成后，按本 ADR 后果⑤的约定回写实测结论（证据：`prototypes/13-capture-time-suppression/演示报告.md`，双轴审查 PASS WITH NON-BLOCKING NOTES）：

1. **拦截点定案**：capture writer 写盘前改写**自己落盘的数据形态**（三个写盘点：`request` 事件的 headers/url/postData、`response` 事件的响应头含 Set-Cookie、`requestfinished` 后异步读 body 再写盘前）。不改浏览器实际请求、**不需要 CDP 层拦截**——「观察不改」（02 纪律）指不改网络行为本身，与「不把秘密写进自己的档案」不冲突。
2. **body 扫描上限 = 128KB（用户拍板 2026-09-06）**：实测 body 全量扫描代价随体积近似线性（100KB 约 0.37ms/请求；header/url 扫描 +0.03ms/请求量级、亚毫秒可忽略）。超限部分跳过全量扫描（仅对已知高危 MIME 仍扫）。
3. **误伤实测 0/20**（32 位订单号 / UUID / 时间戳 / 长数字 ID 等 20 个形似值零误拦）；capture-time（高危秘密）与 export-time（身份类，10）口径实验性验证分离。
4. **请求侧 Cookie**：Playwright `request.headers()` 不暴露浏览器自动附加的 Cookie 头 → 走 `context.cookies()` 补捕获（有微小时间差，接受）。
5. **视觉介质边界**：决策③ 措辞维持不变（截图/视频 = 命中标记 + 外传前人工复核，不做 capture-time）；capture 侧职责 = 产出含指纹的 timeline 行作为精准指针，不做像素抹除。
