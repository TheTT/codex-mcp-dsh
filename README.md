# codex-mcp-dsh

Codex Astra 规划和验收，通过 MCP stdio 让 DeepSeek V4.1 Flash 做审查、测试设计和经批准的修改。用户从 Codex 交互，无需微信、桌面 DSH Host 或另一套手机服务。

**当前预览版 0.4.0-preview.1** · [更新记录](CHANGELOG.md) · [预览版说明](RELEASE_NOTES.md)

支持 Windows，已验证 Node.js 24.20.0 和 DSH 0.2.2-rc.5。使用 GitHub 源码 ZIP 时请先完整解压到固定目录。DSH 模型调用可能计费，发送给 DeepSeek 前请审查授权材料。宿主命令没有文件系统沙箱。

## 推荐安装方式 · 让一个 Codex 会话完成配置

在 Windows 上把仓库放在长期保留的目录，用 Codex 打开仓库，向一个会话发送下面这段话。

> 请阅读本仓库 README.md 和 setup.mjs，将 DSH Bridge 安装到当前用户全局。检查 Node、Codex CLI 和 DSH，运行 install.cmd，保留已有 MCP、Skill 和 AGENTS.md 配置。运行 npm.cmd test 和 npm.cmd run smoke，核对 dsh 的启动路径、全局 Skill 和委派规则。不要读取或复制密钥，不调用付费模型。发现同名冲突时先说明差异，不要覆盖。

升级时先将仓库更新到已审查的目标版本，再告诉会话“请运行 upgrade.cmd 并验证全局配置”。卸载时告诉会话“请运行 uninstall.cmd，核对安装前的配置已恢复”。MCP 直接引用仓库中的 server.mjs，卸载前请保留仓库。

### 安装后哪里发生了变化？

- Codex 用户目录会注册名为 dsh 的 MCP 服务，入口是本仓库的 server.mjs。安装器还会同步 dsh-review Skill，并合并 AGENTS.md 中的委派规则。
- DSH 作为运行时使用。安装器在缺少指定运行时时通过 npm 安装。每个 Worker 启动时，Bridge 在独立的 SDK 目录生成 review.yml，通过 --patch 加载仓库中的 guard.mjs。无需手动向日常 DSH 配置添加插件。
- 使用已有 DSH 登录凭据。安装器不复制凭据，卸载也不删除 DSH 运行时和登录信息。

## 一键脚本

已安装 Node.js、npm 和 Codex CLI 后，在仓库根目录按需选择一条命令。

| 操作 | PowerShell | 行为 |
|---|---|---|
| 安装 | <code>.\install.cmd</code> | 缺少 DSH 时安装固定版本，注册 dsh，安装全局 Skill，合并规则 |
| 升级 | <code>.\upgrade.cmd</code> | 同步当前仓库版本，可重复执行，不自动拉取代码 |
| 卸载 | <code>.\uninstall.cmd</code> | 撤销本安装器管理的变更，保留原有注册、用户文件、DSH、凭据和日志 |

默认使用当前用户的 <code>~/.codex</code>，设置 CODEX_HOME 后以它为准。脚本使用 Windows 默认用户级 npm 目录中的 Codex CLI。其他 npm 安装路径可将 CODEX_CLI_JS 指向 Codex 的 bin/codex.js。系统已有不同版本的 DSH 时会停止，避免影响其他项目。首次需按 DSH 原生流程登录。配置完成后重启旧 MCP 服务，开启新会话确认 dsh 工具和 dsh-review 可用。

安装器保留同路径的已有 dsh，遇到禁用、异路径注册或无法识别的同名 Skill 时停止。AGENTS.md 只追加缺失段落，使用注释标记管理。安装状态和原 Skill 备份位于 CODEX_HOME 下的 codex-mcp-dsh-install.json，请保留在本机。受管内容被手动修改时先核对并保留自己的改动，再处理冲突。旧版手工安装的内容在卸载时会恢复。离线测试不会使用模型额度。

## 手动安装与验证

Windows PowerShell，使用默认用户级 npm 全局目录。已测试 Node 24.20.0、npm 11.19.0、Git 2.55.0.windows.1、@deepseek-ai/dsh 0.2.2-rc.5。项目无 npm 运行时或开发依赖。外部 DSH 提供同版 dsh-llm、dsh-agent、dsh-tools、dsh-sdk-protocol、dsh-sdk-jsonrpc-server、dsh-credentials-local 和 dsh-llm-deepseek 等插件。模型路由为 deepseek-official / deepseek-flash。Node 入口依赖 Windows 的 APPDATA、LOCALAPPDATA 和 USERPROFILE。

在仓库根目录运行以下命令。已有同版 DSH 和认证可跳过第一行。已有 dsh 注册可跳过最后一行。

~~~powershell
npm.cmd install --global @deepseek-ai/dsh@0.2.2-rc.5
npm.cmd ci --ignore-scripts
npm.cmd test
npm.cmd run smoke
codex.cmd mcp add dsh -- (Get-Command node.exe).Source (Resolve-Path server.mjs).Path
~~~

按 DSH 原生方式登录。插件让原生凭据服务使用用户主目录下 .dsh/.credentials.yaml，不复制密钥。该服务需要在旁边创建锁文件。仅允许写仓库的沙箱会报 EPERM。离线 smoke 不使用已有认证。可将 skills/dsh-review 复制到 ~/.codex/skills/，将 delegation.md 内容合并至 ~/.codex/AGENTS.md。重启 MCP 服务并开启新会话后，Codex 可主动选择委派。简单任务、敏感材料和仅限本地的工作跳过委派。移动仓库后需更新注册路径。仅对手动安装，卸载时用 codex.cmd mcp remove dsh 并移除自己添加的 Skill 和规则。

node live.mjs 使用真实模型并计费。它仅发送示例任务，核对固定程序和参数，批准示例语法检查并验证返回 ORCHID。已验证 Windows 上的初始化、真实工具循环、单次批准和结果回传。模拟测试覆盖超时、重复请求、取消、断线、审批和推理计时。

## 调用约定

1. dispatch 传 id、prompt、可选 brief 和 workspace。使用小写 UUID，重试沿用原 id 和相同输入。模型通过 read_brief 读取明确提交的材料。可选 image 包含 mimeType 和标准 base64 data（最多 400 万字符），接受 PNG、JPEG、WebP、GIF。只提交允许发往 DeepSeek 的内容。
2. wait 传 id、相同 workspace、上次 cursor 和可选 timeoutMs（上限 30000）。inspect 随时读取。不同 workspace 可并行，每个服务实例的同一 workspace 同时处理一项。每项有独立 SDK 主目录。workspace 是逻辑标签，不能指定文件系统路径。
3. approve 传 id、workspace、ticket 和布尔 allow。逐项核对 approval 中的程序、参数、目录、范围和完整 stdin。未指定 project 时只允许 Node --check --input-type=module - 检查 brief。项目模式还可请求指定编辑和命令。60 秒过期，断线和重放拒绝。其余原生工具由进程内 guard 拒绝，SDK 的普通 approval/request 缺完整参数，统一拒绝。
4. cancel 请求停止，等待 finished 确认线程退出。每 5 秒检查，连续推理 90 秒尝试将提示排入下一步，150 秒请求停止。入队不保证当前生成消费提示，任务总限时 10 分钟。已完成工具输出逐条保存。可把 diff 和测试摘要作为 brief 提供。无法恢复未完成推理。断线后原服务尝试取消，重连用 inspect 查询；unconfirmed 表示缺少可确认的结束记录，禁止自动重派。

任务日志和 SDK 会话保存在 %LOCALAPPDATA%/codex-mcp-dsh，包含明文材料和结果，按需在停服后清理。usage 汇总上报的 token。可通过 DSH_INPUT_PER_MILLION 、DSH_OUTPUT_PER_MILLION、DSH_CACHE_READ_PER_MILLION 和 DSH_CACHE_WRITE_PER_MILLION 提供同一币种的每百万 token 单价。四类计数互斥。旧日志缺少缓存数据或非零项缺少价格时不估算。以账单为准。

## 架构与升级

参考 [google-q-dot/dsh-mcp-bridge](https://github.com/google-q-dot/dsh-mcp-bridge) 的重连思路。该项目围绕已启动的桌面 Host。本项目使用 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 随包 SDK、Cordis 插件和 Worker，不复用其桥接代码。以本机安装包 src 和 lib/types 为接口基线。Worker 隔离生命周期，不提供操作系统级安全边界。

升级先在独立环境核对 DSH 的 SDK 帧、工具 guard 顺序、模型 ID、认证路径和 steer/cancel 签名。同步修改 sdk.mjs 的版本检查、README 和 package.json，运行 npm.cmd install --package-lock-only，再跑单测、smoke 和 live。出现回归时恢复固定版本。禁止提交 profile、凭据、日志和本地交接文件。

## 项目授权

dispatch 可传 project。root 为绝对目录，files 是经过审查、允许发送给 DeepSeek 的文件列表，使用正斜线。editable 必须是其子集。示例仅允许读取 watch.mjs、修改已有测试并请求一个命令。

~~~json
{
  "root":"D:/example",
  "files":["watch.mjs","watch.test.mjs"],
  "editable":["watch.test.mjs"],
  "commands":[{"program":"D:/Program Files/nodejs/node.exe","args":["--check","watch.test.mjs"]}]
}
~~~

模型用 project_action 自行按需读取，或提交唯一文本替换和命令索引。每次批准前复核内容、文件哈希、程序、参数、目录与任务授权。修改前检查原文，命令不经 shell。程序以本机权限运行，工作目录无法限制它可访问的路径。只向可信工作区授予必要权限，避免运行未审核脚本。命令输出会传给模型并记录，禁止包含秘密。项目命令超时 10 秒。文件检查与写入之间存在竞争窗口，避免同时改动文件。

node project-live.mjs 用真实模型修改隔离示例并检查语法。node guide.integration.mjs 用本机 DSH SDK 和模拟流验证引导消息 ID 进入后续请求，无需模型凭据。queued 表示入队，in-request 表示进入 SDK 请求，不能证明远端模型已处理。退出时仍未观察到请求的已入队引导记为 unconfirmed。仅明确入队前失败时在本段内重试一次。node stall.mjs 用真实 SDK 在进入模型请求前模拟持续停滞，验证 90 秒入队和 150 秒停机。仍需验证自然长推理中的提示消费、图片、并发和异常退出后的子进程回收。

## 0.2.0 协作验证

重新启动 MCP 进程后检查 initialize 的 serverInfo.version 和 tools/list 的 dispatch.project。旧会话可能仍保留只读声明。仓库中的 skills/dsh-review/SKILL.md 提供任务分配规则，已安装副本需单独同步。

同一任务第一次 read 返回全文。后续 read 可传 ifUnchanged 为 true，内容相同返回 Unchanged since last read，变更后返回新全文。省略该选项可强制重读。状态只在当前任务内存中保留。

batch 的 edits 数组包含 2 至 8 个不同文件的 file、before、after，每个文件一次唯一替换。审批展示每个文件的原文、替换和哈希。整批使用一张票，任何一项不符合授权都应拒绝。写入前统一核对原文，写入中途出错会尝试恢复已完成的文件，无法保证跨文件原子性，失败时需复查全部文件。命令仍单独审批。

下列脚本会使用本机认证并消耗模型额度，示例保存在被忽略的 .trial 目录。

- node loop-live.mjs 验证 DS 读源码、提交测试、观察断言失败、修复和重跑。审批器仅接受预先审查的精确替换和命令。
- node batch-live.mjs 经 MCP stdio 验证随机文本读取、条件重读、跨文件审批及拒绝重复票据。
- node guide-live.mjs 在首次推理时提前引导，用随机标记验证后续响应。该实验不测自然长推理时限。

## 性能与复测

见 [性能对照](PERFORMANCE.md)。重启服务后检查 tools/list 是否提供 compact。wait 和 inspect 可传 compact:true，省略中间阶段和重复用量，命令答案超过 512 个 UTF-16 代码单元时保留首尾各 256 个及原始字节数。审批、最终结果、失败标记、总用量和原始游标保留。用请求前的 cursor 去掉 compact 可重取细节。等待超时仍检查 finished。直接调用 Jobs.approve 时请 await。

project_action 可用 kind summary 获取文件 SHA-256、字节数、行数和前 160 个字符。每次检查当前授权并重读校验，force:true 可重算。每个常驻工作区按规范根目录、完整授权、相对路径和版本缓存最多 64 条摘要，重启清空。首次 read 仍返回全文。无 brief 时不注册 brief 工具，项目操作按权限裁剪。

每项保留独立 Worker 和 SDK 目录。可在启动前设置 DSH_COMPILE_CACHE=1 试用项目任务的工作区 Node 编译缓存。首轮可能更慢，限可信本地目录，停服后可清理对应 sdk/compile-cache。默认不启用此选项。保留 90/150/600 秒限制，宿主命令异步执行，取消后等待直接子进程关闭和 Worker 退出，不保证回收孙进程。

## Bridge 协作接口（0.3.0 起）

先检查 tools/list。旧进程需重启才会发布新接口。仓库 Skill 和 delegation.md 已更新，全局安装副本需单独同步。

- prewarm 只传 workspace。可在规划或准备夹具时提前发起，复查同一 workspace 的 ready。返回 id 是预热会话标识，正式 dispatch 另用新任务 UUID。无任务文件、brief 或命令授权的 Worker 最多等 60 秒，绑定一次后退出。预热计入总成本。
- dispatch_many 传 tasks 数组，每项沿用 dispatch 格式，最多 8 个不同工作区。先检查依赖，显式分配互不冲突的文件。服务按规范路径检测读写冲突，带宿主命令的项目不能和其他任务同时派发。不同服务进程和外部编辑器之间无文件锁。启动可能部分成功，核对每个 id 和状态，不要整组重派。
- collect 传 tasks 数组，每项含 id、workspace 和上次 cursor，另可传 timeoutMs，最多 30000。返回各任务完整待审批内容、增量证据、状态、用量和结果。已读审批在决策前仍会显示。每张票分别调用 approve，过期或重放会被拒绝。只继续查询未结束任务。断线重新 inspect，取消等 finished。
- dispatch 可选 workflow。repair 须明确 editable 和命令，请求复现、修复和重测。review 仅允许只读项目。符合格式时返回 report，包含 summary 和三个字符串数组 files、tests、risks。视作模型陈述，核对实际文件和命令状态。无效格式保留原始结果，完整 inspect 也能取回原文。
- project_action 支持 read_many、index、changes。files 省略时使用全部授权文件，每批最多 30 项、原文合计最多 300000 字节、序列化结果最多 100000 字节。index 提取简单声明和静态相对导入，记录同工作区、同授权下的文件及行哈希。changes 可传 versions 数组（file 和 sha256），默认比较上次 index。两个相隔的改动合并为一个范围，最多返回 2048 个当前字符，超过 2048 行或缺少基线时只给索引。按需 read 验证。行哈希最多保留 64 个文件，重启清空。
- route 接收 task 和同类实测 DS 总耗时 history（毫秒）。本地限制、敏感、未经授权、缺少验收标准或缺少对照时返回 local。localMs 高于历史中位数后，独立且无冲突的多模块按 codexFree 返回 mixed 或 multi，其余返回 serial。建议不产生授权。

~~~json
{"task":{"authorized":true,"oracle":true,"independent":true,"modules":2,"codexFree":true,"localMs":22000},"history":[17000,19000,21000]}
~~~

### 计量与验收

node codex-usage.mjs <本机rollout文件> [ISO起始时间] 只输出本地累计数值或窗口差值。没有窗口前基线时返回 null。不要将 rollout、会话目录或任务日志传给模型。独立基准从 Codex CLI 的 turn.completed 提取用量。

离线执行 npm.cmd test、node guide.integration.mjs、npm.cmd run smoke、node review-bench.mjs。以下命令会使用本机认证和额度，每次基准指定新的标签。详见 [项目级性能报告](PROJECT_PERFORMANCE.md)。

~~~powershell
node project-bench.mjs sample1 ABCD
node project-bench.mjs sample2 DCBA --warm
node project-report.mjs sample1 sample2
node parallel-live.mjs
node loop-live.mjs
node batch-live.mjs
node guide-live.mjs
~~~

## 低开销委派

在 tools/list 确认 quiet、category、policy 可用。旧接口继续支持 compact。按以下顺序使用新能力。

1. 对已授权且有独立验收条件的常规任务，在 dispatch 顶层加 category，例如 watch-fix。首个样本可用正常的显式委派积累数据。不要为填充历史而调用模型。相同工作区下只把任务规模、验收和权限相似的任务放入同一类别。
2. 后续同类任务可附上 policy。没有可用历史、最近一次失败、本地耗时估计不高于历史中位数、仅限本地、敏感或缺少明确授权与验收标准时，返回 dispatched=false 和 route=local，不创建任务。已经派发过的相同 ID 仍按原记录查询。此判断只决定是否派发当前任务。多模块先用 route，传 workspace 和 task.category 就能读取历史，也可显式提供 history。依赖关系和文件授权仍由调用者检查。敏感材料不要传给 Bridge。
3. wait、collect、inspect 可传 quiet=true。等待只在待审批、终态、无法确认或超时返回。单项审批内容完整，approve 加 quiet=true 后命令仅返回票据和状态码，DS 仍能看到命令输出。保留初始 cursor，诊断时用 inspect 去掉 quiet 和 compact 重放。不要把超时视为失败或重派。
4. repair 在每次改动后清空先前检查，提示 DS 哪些命令仍需请求，拒绝或过期后阻止后续项目操作。evidence.edited 为实际修改文件，remaining 为尚未通过的命令索引，checked 仅表示发生过编辑且最后一次编辑后所有授权命令均返回 0，不能证明测试覆盖充分。只授予验收必需的命令。每个操作仍需单独核对审批。最终验收由 Codex 完成。

~~~json
{"category":"watch-fix","policy":{"authorized":true,"oracle":true,"localMs":30000}}
~~~

示例为 dispatch 的附加参数，localMs 应使用同类本地工作的实际估计。历史按单个 DS 任务从派发到退出计时，含审批，不含后续 Codex 验收。多任务整体耗时应手工传给 route 的 history。

index 建立的版本基线可跨服务重启供 changes 使用。工作区目录下的 performance-v1.json 仅缓存哈希、耗时和失败标记，每个工作区最多 64 份文件索引、64 类任务，每类最近 20 次。授权范围和规范根目录仍需相同。哈希也可能暴露低熵内容，请保留在本地。停止服务后可删除对应缓存重置基线。任务日志及 SDK 目录仍可能含明文，另行管理。

## 本地费用与额度统计

在 Codex 会话的终端运行以下命令。只读本机已有记录，不发起模型请求。普通终端没有 CODEX_THREAD_ID 时，使用 --rollout 指定自己的会话 JSONL。不要将该文件上传或发给模型。

~~~powershell
npm.cmd run economics
node economics.mjs --rollout "D:\example\rollout.jsonl" --since 2026-12-17T00:00:00+08:00 --until 2026-12-17T01:00:00+08:00
node economics.mjs --ds "D:\example\task-uuid.jsonl"
node economics.mjs --bench quiet-1,quiet-2,quiet-3 --monthly 140 --capacity 10000000
node economics.mjs --bench quiet-1,quiet-2,quiet-3 --capacity weekly
~~~

- session.tokens 是会话累计计数或时间差，uncached 为输入减缓存。没有起点前计数时差值为 null。fiveHours 与 week 使用账户最近一段连续、同重置时间的读数。changePoints 是百分点，segmentOnly 表示观察中发生过重置或回退。apparentTokensPerWindow 只是将这段会话未缓存输入线性外推至 100%，没有有效变化时不推算。
- --ds 可重复，指定 Jobs 的 task-*.jsonl，默认日志在 %LOCALAPPDATA%/codex-mcp-dsh 及其 ws-* 子目录。按整个任务计价，不随会话时间范围裁剪。记录缺失、未确认退出、缓存写入价格未知时返回 null。加入 --current --since 起点 --until 终点 --baseline 数值，可把同工作纯 Codex 的未缓存输入数作为基线。只选择对应的任务，避免混入其他会话。
- --bench 读取 .trial 下的项目基准标签，A 是纯 Codex，BCD 是三种协作模式合计。按 A 的平均未缓存输入乘以相同任务数，扣除协作组实际未缓存输入得到 savedUncached。缺基线或验收失败不估算节省。不要混合同名不同工作量的样本。
- --tier flash 默认按空闲每百万未缓存输入、缓存读取和输出分别 1、0.02、4 元，high 分别 4.5、0.15、13.5 元。dsCny 是该费率下的新增费用估计，实际以账单为准。--monthly 是假定全部用于 Codex 的 Plus 月费，默认 140 元。
- --capacity 为假设每月未缓存输入等效量。省略时只给盈亏点 breakEvenMonthlyTokens，不估净值。weekly 用账户周读数与所选会话的比例乘以每月平均周数，仅用于情景分析。并行会话、缓存、输出、模型、读数取整和五小时限制都会影响结果。netValueCny = savedUncached × 月费 ÷ 假定月容量 − dsCny。它是用满额度时的机会价值，不能当作实际账单节省。

## 参与和许可

欢迎通过 Fork 和 Pull Request 贡献。请先阅读[贡献指南](CONTRIBUTING.md)。涉及安全问题请按[安全报告流程](SECURITY.md)私下联系维护者。

本仓库代码采用 [MIT License](LICENSE)。外部 DSH、Codex 及相关服务适用各自的许可和使用条款。
