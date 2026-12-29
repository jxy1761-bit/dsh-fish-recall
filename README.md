<img align="right" src="assets/icon.svg" width="72" alt="潮笺">

# 潮笺 · Fish Recall for DSH

> **实验性版本 · 不提供长期维护**　DSH 移植版保留现有源码和安装包供试用，后续不承诺功能同步、兼容性适配或定期修复。长期维护仅面向 [AstrBot 版](https://github.com/jxy1761-bit/astrbot_plugin_fish_recall)。两版配置和数据不能直接互换。§n§n[下载实验版 v1.1.0](https://github.com/jxy1761-bit/dsh-fish-recall/releases/tag/v1.1.0) · [所有发行记录](https://github.com/jxy1761-bit/dsh-fish-recall/releases) · [全部 40 项设置](docs/settings.md) · [测试范围](docs/verification.md) · [问题反馈](https://github.com/jxy1761-bit/dsh-fish-recall/issues)

给 DeepSeek Harness（DSH）中的一个会话建立可查原文的长期记忆。比如聊过“给望远镜取名叫云杉港”，之后既能按名字搜回这段话，也能分辨结果来自对话还是角色手记。

**只用本地关键词检索就可以开始。** 初次安装未绑定会话，保存、自动引用、模型工具、向量服务和配对均关闭。无需潮汐、游戏账号或外部向量数据库。

| 想做什么 | 从哪里开始 |
| --- | --- |
| 记住新对话 | 仅保存绑定会话和人格下符合条件的已完成对话 |
| 核对记忆来源 | 按关键词或编号查原话，对照时间线、来源与手记 |
| 让角色自己回想、写手记 | 分别授权自动引用、主动查找、写入手记 |
| 隐藏不再适用的记忆 | 明确请求归档，模型须本轮先查到目标，原始记录保留在本机 |
| 按相近含义查找 | 接入自己的嵌入服务，关键词仍可独立工作 |
| 核对游戏中的实际行动 | 选装潮汐并开启联动，相关回执可补充来源 |

## 安装前确认

- 本仓库用于 DeepSeek Harness。AstrBot 用户请使用 [AstrBot 版潮笺](https://github.com/jxy1761-bit/astrbot_plugin_fish_recall)。两版配置、会话标识和数据库各自独立，安装脚本不导入历史数据。
- 已验证 Windows 上的 DSH 0.3.0-rc.2、Node.js 24.22.3。宿主需要 `node:sqlite` 及相应插件接口。安装脚本使用 PowerShell 7（`pwsh`）和 Windows 目录联接。无需 `npm install`。其他系统、宿主版本请先独立验证。
- 先运行一次目标 DSH 再完全退出。找到**该实例实际使用的** `DSH_HOME`，确认其中有 `profiles/desktop/package.json`，Web 端对应 `profiles/web/package.json`。备份 profile 和已有的 `fish-recall` 数据目录。
- 将插件放在长期保留的本地目录，避免临时目录和可被他人修改的位置。目录联接会让 DSH 直接加载这里的代码。不同实例请使用各自的主目录。

## 交给 Agent 一键部署

将以下内容发给能操作本机的 Agent。把尖括号里的路径换成实际位置，Web 端将 desktop 改为 web。

~~~text
请将 潮笺 Fish Recall v1.1.0 部署到我的 Windows DSH。
仓库 https://github.com/jxy1761-bit/dsh-fish-recall
目标 DSH_HOME = <已初始化且允许修改的 DSH 主目录>
目标 profile = desktop
插件父目录 = <长期保留的本地目录>

只处理以上目标。先确认 PowerShell 7、宿主兼容性、目标已退出且 profile 下存在 package.json。
路径不明、同名插件冲突或目标仍在运行时停止并说明原因。不要改其他实例、AstrBot、模型或数据库。
从该仓库克隆 v1.1.0 到父目录下的新目录 dsh-fish-recall。核对标签、package.json 的名称与版本。
阅读 README 和 install.ps1，备份目标 profile 及已有插件数据，不输出私密内容。
在仓库根目录执行 pwsh -NoProfile -File ./install.ps1 -DshHome "<实际主目录>" -Profile desktop -WhatIf
核对预览只作用于目标 profile 后，去掉 -WhatIf 执行一次。无需 npm install，不要关闭安全策略。
检查 dependencies、dsh.profile.bundles、node_modules 下的目录联接及其目标。
仅在已获授权时启动这个实例，验证设置页出现「潮笺」。不代发消息，不绑定会话，不启用额外权限。
报告版本、安装路径、备份位置、实际验证结果和回滚命令，提醒我在目标会话用 /recall_bind 绑定、/recall_status 检查。
~~~

## 手动安装

从[发行页](https://github.com/jxy1761-bit/dsh-fish-recall/releases/tag/v1.1.0)下载 `dsh-fish-recall-1.1.0.zip` 和 `SHA256SUMS.txt`。用 `Get-FileHash ./dsh-fish-recall-1.1.0.zip -Algorithm SHA256` 对照校验值，解压后进入含 `install.ps1` 和 `package.json` 的目录。也可以在长期保留的父目录执行以下 Git 命令，两种方式任选一种。

~~~powershell
git clone --depth 1 --branch v1.1.0 https://github.com/jxy1761-bit/dsh-fish-recall.git dsh-fish-recall
Set-Location ./dsh-fish-recall
~~~

在该目录打开 PowerShell 7。下例路径仅为示例，请换成实际主目录。这个变量只决定脚本目标，不会更改桌面快捷方式使用的主目录。

~~~powershell
$dshRoot = 'E:/DSH-Test'
$target = 'desktop'  # Web 实例改为 'web'
if (-not (Test-Path -LiteralPath "$dshRoot/profiles/$target/package.json")) { throw '目标尚未初始化或路径有误' }
pwsh -NoProfile -File ./install.ps1 -DshHome $dshRoot -Profile $target -WhatIf
~~~

核对预览中的路径后，在同一窗口执行安装。

~~~powershell
pwsh -NoProfile -File ./install.ps1 -DshHome $dshRoot -Profile $target
~~~

脚本在配置文件旁生成 `package.json.fish-backup-*`，添加 `dsh-fish-recall` 的 `link:` 依赖和 bundle，并在该 profile 的 `node_modules` 建立同名联接。重启目标桌面端或 Web 宿主，再打开设置。安装第二个插件时请串行执行。

## 首次使用与验收

1. 在目标会话发送 `/recall_bind`。打开 **设置 → 潮笺 → 会话与权限** 核对会话 ID、人格预设。`/recall_status` 可以查看绑定状态、收录及检索计数。
2. 在「收录与自动引用」只开启「保存已完成的对话」，保存设置。发一条虚构消息“今天把望远镜取名叫云杉港”，等模型完整回复。再查状态，确认收录数变化。
3. 开启「允许本机面板显示原文」，在本机面板查“云杉港”。想让模型自己查，在「模型工具」开启「允许主动查找」，问“请用工具查一下望远镜叫什么，附原话编号”。核对返回的编号和原文。只做本机检索可保持向量和自动引用关闭。
4. 关闭保存可以停止收录新对话。`/recall_unbind` 解绑并保留档案。换会话或人格会切换档案。潮笺手记写进记忆库，已有 Markdown 日记可由 [潮汐](https://github.com/jxy1761-bit/dsh-fish-tide) 另行授权读取。

## 从本机检索开始

1. 开启保存对话，发送一轮合成对话，等模型完整回复，再刷新统计。只有开启后符合条件的已完成对话进入新档案。不会扫入旧库或其他会话。
2. 按需开启明细，按文字或记录号核对原文。可填写 IANA 时区，如 Asia/Shanghai，留空沿用本机。生日、相识日期和检索时附带日期均可独立设置。
3. 开启自动引用后，相关片段会进入聊天模型请求。可调整条数、正文字符预算、同片段冷却及统计保留时间。主动查找工具 fish_recall_search 使用单独的条数限制。
4. fish_recall_note 保存角色手记。手记只证明曾有这份自述。fish_recall_archive 需要开启查找与归档，在当前绑定会话明确提出归档，模型须在本轮先检索编号。每次最多三条，归档后保留原文，退出正常检索。
5. 可选向量检索使用兼容 OpenAI 的根地址，例如服务自带版本路径时填到 /v1，插件追加 /embeddings。填写模型 ID、密钥环境变量名或本机密钥。维度为 0 时自动识别。可配置超时、批次、间隔及相似度。纯语义命中还需通过 0.72 下限等过滤。开启会上传查询和待编码的历史片段，切换模型会重新编码。服务不可用时保留关键词检索。
6. 对接潮汐时，两端绑定同一会话和人格，并在潮汐的送达后分析中授权联动。可设置回看天数及超时。外部世界的相关已核对回执可补充检索。纯陪伴不请求新的游戏回执。切换潮汐模式不会消除宿主和记忆库已有对话。
7. 配对仅交换匿名统计。先配置对端根地址、专用随机令牌与超时。查询和分享分别授权。直连默认关闭，启用时双方使用至少 32 位随机令牌，只开放配对统计路由，远端必须使用 HTTPS。不要使用 DSH 的登录凭据充当配对令牌。

配置位于 DSH_HOME 下 fish-recall/settings.json，档案位于 fish-recall/scopes 内。明文存储，请仅在可信单人环境使用。本机面板隐藏原文不会清除数据库或已进入模型上下文的历史。更新前请停机备份整个目录。

## 归档与核验示例

可先问「请查找上次给望远镜起的名字，附原话编号」。核对结果后，明确发出「请归档手记 #7，先查找观星椅，再只归档这条」。把编号和主题替换成实际内容。同一轮必须先命中该编号。以工具回执和归档统计为准。未更改、冷却中、编号不匹配均表示没有执行归档。

启用潮汐联动后，购入、工资、车费只补充对应动作。一次最多附三条。按实际对象在回执前后两天内关联本会话片段，并核对来源签名。面板的关联数不能证明物品现在归谁。仅关闭联动不会删除历史记录。默认不接入外部世界。

## 与潮汐一起使用

可选装 [潮汐](https://github.com/jxy1761-bit/dsh-fish-tide)，在**同一 DSH 实例、同一会话和同一人格预设**下分别执行 `/tide_bind` 和 `/recall_bind`。两个插件各自只绑定一个目标会话。先核对 ID，再决定是否打开以下两项。

1. **设置 → 潮汐 → 送达后分析 → 允许潮笺联动与异议更正**。
2. **设置 → 潮笺 → 潮汐联动 → 引用潮汐行动回执**。

只有潮汐进入外部世界并取得可核对的回执后，检索才可能附带相关行动。纯陪伴仍可使用各自的日常功能。购买记录能证明当时买过，无法证明物品现在仍由谁持有。同实例联动无需开启跨实例配对。

## 数据、权限与排障

- **仅用于可信的单人环境。** 设置和 SQLite 数据为明文。不要公开管理端口、访问令牌、数据库、日记、未经脱敏的日志或带会话标识的截图。密钥优先填环境变量名，确保启动 DSH 的进程继承变量。更换后重启核对。
- 自动引用和查找结果可能进入聊天模型上下文。向量服务会收到待编码文本，包括已有记录和新查询。仅做本地检索也要考虑 DSH 自己使用的聊天服务。
- **设置页没有插件**　核对启动实例的主目录和 profile，确认联接目标未移动、配置含 bundle，完全退出再重开。若提示 `node:sqlite` 不可用，检查宿主自带运行时。仅升级系统 Node 可能无效。
- **已安装却没有效果**　在绑定对话执行 `/recall_status`，检查预设和开关。新档案没有旧会话内容。检查保存开关、完整回复、索引进度和引用冷却。向量服务异常先试关键词。
- **同名依赖冲突**　先找原安装目录并备份。不要覆盖或递归删除 `node_modules` 下的链接。旧安装脚本若带 `-Plugin` 参数，请指定 `-Plugin recall` 仅卸载本插件。

## 更新、卸载与回滚

1. 完全退出该实例。备份目标 profile 和上面列出的数据目录。保留旧插件文件夹。
2. 在原安装目录使用前文的 `$dshRoot` 和 `$target` 运行以下命令。先检查预览，再执行卸载。

~~~powershell
pwsh -NoProfile -File ./install.ps1 -DshHome $dshRoot -Profile $target -Uninstall -WhatIf
pwsh -NoProfile -File ./install.ps1 -DshHome $dshRoot -Profile $target -Uninstall
~~~

3. 只想卸载时重启即可。脚本保留源文件和数据。升级时在新目录按安装步骤重新登记，重启检查绑定、统计和设置。
4. 回滚时退出实例，用新目录的脚本卸载新版本，再从旧目录安装。发生数据迁移时先另存新数据，再恢复配套的旧备份。若配置写入异常，核对备份差异后仅恢复受影响的条目，避免覆盖其他插件的后续更改。

## 开发与反馈

在本仓库根目录用 Node 24 运行独立测试。测试使用合成数据和本地服务。

~~~powershell
node --test --test-concurrency=3 tests/*.test.mjs
~~~

将两个仓库以 `dsh-fish-tide` 和 `dsh-fish-recall` 为名放在同一父目录，切到 [潮汐仓库](https://github.com/jxy1761-bit/dsh-fish-tide) 根目录再运行 `node --test --test-concurrency=3 paired/*.test.mjs`。详见[联合验收记录](docs/verification.md)。世界、社区和外部桥接使用本地测试服务，接入自己的服务前需核对协议与权限。

遇到问题请在 [Issues](https://github.com/jxy1761-bit/dsh-fish-recall/issues) 提供 DSH 版本、插件版本、桌面或 Web、复现步骤和脱敏错误。感谢 LivingMemory 在长期记忆与检索方面提供的设计启发。

许可证为 [AGPL-3.0-only](LICENSE)。
