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

模型用 project_action 自行按需读取，或提交唯一文本替换和命令索引。每次批准前复核内容、文件哈希、程序、参数、目录与任务授权。修改前检查原文，命令不经 shell。程序以本机权限运行，工作目录无法限制它可访问的路径。只向可信工作区授予必要权限，避免运行未审核脚本。命令输出会传给模型并记录，禁止包含秘密。同步命令可能阻塞轮询，超时 10 秒。文件检查与写入之间存在竞争窗口，避免同时改动文件。

node project-live.mjs 用真实模型修改隔离示例并检查语法。node stall.mjs 用真实 SDK 在进入模型请求前模拟持续停滞，验证 90 秒入队和 150 秒停机。仍需验证自然长推理中的提示消费、图片、并发和异常退出后的子进程回收。
