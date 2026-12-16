# codex-mcp-dsh

Codex Astra 规划和验收，通过 MCP stdio 让 DeepSeek V4.1 Flash 做审查、测试设计和经批准的修改。用户从 Codex 交互，无需微信、桌面 DSH Host 或另一套手机服务。

## 运行与验证

Windows PowerShell，使用默认用户级 npm 全局目录。已测试 Node 24.20.0、npm 11.19.0、Git 2.55.0.windows.1、@deepseek-ai/dsh 0.2.2-rc.5。项目无 npm 运行时或开发依赖。外部 DSH 提供同版 dsh-llm、dsh-agent、dsh-tools、dsh-sdk-protocol、dsh-sdk-jsonrpc-server、dsh-credentials-local 和 dsh-llm-deepseek 等插件。模型路由为 deepseek-official / deepseek-flash。Node 入口依赖 Windows 的 APPDATA、LOCALAPPDATA 和 USERPROFILE。

在仓库根目录运行以下命令。已有同版 DSH 和认证可跳过第一行。已有 dsh 注册可跳过最后一行。

~~~powershell
npm.cmd install --global @deepseek-ai/dsh@0.2.2-rc.5
npm.cmd ci --ignore-scripts
npm.cmd test
npm.cmd run smoke
codex.cmd mcp add dsh -- (Get-Command node.exe).Source (Resolve-Path server.mjs).Path
~~~

按 DSH 原生方式登录。插件让原生凭据服务使用用户主目录下 .dsh/.credentials.yaml，不复制密钥。该服务需要在旁边创建锁文件。仅允许写仓库的沙箱会报 EPERM。离线 smoke 不使用已有认证。可将 skills/dsh-review 复制到 ~/.codex/skills/，将 delegation.md 内容合并至 ~/.codex/AGENTS.md。重启 MCP 服务并开启新会话后，Codex 可主动选择委派。简单任务、敏感材料和仅限本地的工作跳过委派。移动仓库后需更新注册路径。卸载用 codex.cmd mcp remove dsh，并移除安装的 Skill 和对应全局指令。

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
