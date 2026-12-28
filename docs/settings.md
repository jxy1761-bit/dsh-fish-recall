# DSH 原生设置索引

在设置中展开对应插件，修改后保存。这里的键名也可用于 cordis.patch.yml。空值表示未配置。密钥只显示是否已设置，不会由面板读回。数字范围包含两端。

## 潮笺 · 7 组，共 40 项

### 会话与权限（binding）

在目标会话发送 /recall_bind。收录按会话和人格隔离，时区留空使用本机时区。

| 名称 | 键名 | 类型或范围 | 初始值 |
|---|---|---|---|
| 启用绑定 | binding.enabled | 开关 | 关 |
| 会话 ID | binding.owner_session | 文本 | 空 |
| 人格预设 ID | binding.persona_id | 文本 | 空 |
| 面板显示名 | binding.display_name | 文本 | 空 |
| 时区（IANA） | binding.timezone | 文本 | 空 |

### 收录与自动引用（memory）

记录和引用可分别开启。本地数据以明文存储，引用的内容会进入模型上下文。

| 名称 | 键名 | 类型或范围 | 初始值 |
|---|---|---|---|
| 保存已完成的对话 | memory.save_turns | 开关 | 关 |
| 自动引用相关记忆 | memory.inject | 开关 | 关 |
| 允许本机面板显示原文 | memory.details | 开关 | 关 |
| 自动引用条数上限 | memory.automatic_limit | 1 至 12 | 4 |
| 主动查找条数上限 | memory.tool_limit | 1 至 20 | 6 |
| 正文预算（字符） | memory.budget | 500 至 6000 | 1450 |
| 同片段冷却（秒） | memory.cooldown | 0 至 86400 | 120 |
| 统计保留天数 | memory.metrics_days | 1 至 365 | 30 |

### 模型工具（tools）

归档需要用户明确请求，并在同一轮先查找记录。归档保留本地原文。

| 名称 | 键名 | 类型或范围 | 初始值 |
|---|---|---|---|
| 允许主动查找 | tools.lookup | 开关 | 关 |
| 允许写入手记 | tools.notes | 开关 | 关 |
| 允许按请求归档 | tools.archive | 开关 | 关 |
| 归档冷却（秒） | tools.archive_cooldown | 10 至 3600 | 60 |

### 向量检索（embedding）

默认使用本地关键词。开启后记忆片段和查询会发送给所选服务。填 OpenAI 兼容根地址，系统会追加 /embeddings。完全无关键词重合时另有 0.72 的保守下限。

| 名称 | 键名 | 类型或范围 | 初始值 |
|---|---|---|---|
| 启用向量检索 | embedding.enabled | 开关 | 关 |
| 嵌入服务地址 | embedding.base_url | 地址 | 空 |
| 嵌入模型 ID | embedding.model | 文本 | 空 |
| 密钥环境变量名 | embedding.api_key_env | 文本 | 空 |
| 嵌入密钥 | embedding.api_key | 密钥 | 空 |
| 维度（0 自动） | embedding.dimensions | 0 至 32768 | 0 |
| 请求超时（秒） | embedding.timeout | 1 至 30 | 5 |
| 每批片段数 | embedding.batch_size | 1 至 32 | 4 |
| 批次间隔（秒） | embedding.interval | 1 至 300 | 6 |
| 候选相似度下限 | embedding.threshold | 0 至 1 | 0.64 |

### 纪念日（calendar）

完整日期按年提醒，可留空。

| 名称 | 键名 | 类型或范围 | 初始值 |
|---|---|---|---|
| 检索时附上相关日期 | calendar.enabled | 开关 | 关 |
| 角色生日 | calendar.birthday | 日期 | 空 |
| 相识日期 | calendar.met | 日期 | 空 |

### 潮汐联动（tide）

两插件需绑定同一会话与人格，且潮汐端开启联动。仅在外部世界模式读取已核对的回执。

| 名称 | 键名 | 类型或范围 | 初始值 |
|---|---|---|---|
| 引用潮汐行动回执 | tide.enabled | 开关 | 关 |
| 回看天数 | tide.history_days | 1 至 90 | 7 |
| 查询超时（秒） | tide.timeout | 1 至 30 | 3 |

### 配对统计（peer）

仅共享数字汇总，不传递记忆原文。查询对端与允许对端查看是两项独立授权。直连需设置双方共享的随机令牌（至少 32 位）。

| 名称 | 键名 | 类型或范围 | 初始值 |
|---|---|---|---|
| 启用配对 | peer.enabled | 开关 | 关 |
| 对端地址 | peer.url | 地址 | 空 |
| 令牌环境变量名 | peer.token_env | 文本 | 空 |
| 配对令牌 | peer.token | 密钥 | 空 |
| 向对端分享匿名统计 | peer.share | 开关 | 关 |
| 请求超时（秒） | peer.timeout | 1 至 30 | 5 |
| 允许使用配对令牌直连 | peer.direct | 开关 | 关 |
