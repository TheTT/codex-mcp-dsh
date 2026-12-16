# 参与贡献

请先查看现有 Issue 和 PR。较大的接口改动建议先开 Issue 讨论。安全问题请走[私下报告流程](SECURITY.md)。

1. Fork 本仓库，在自己的 Fork 中从最新的 master 建立主题分支。
2. 在 Windows 上使用 Node.js 24.20.0，运行以下离线检查。单元测试不需要登录或安装全局 Skill。
3. 每次 PR 聚焦一个目的。修复缺陷时补回归测试，接口变更同步更新文档。
4. 将分支推送到自己的 Fork，向 TheTT/codex-mcp-dsh 的 master 发起 PR。说明变更、测试和已知风险，等待维护者审查。

~~~powershell
npm.cmd ci --ignore-scripts --offline --no-audit --no-fund
npm.cmd test
git diff --check
~~~

提交和 PR 标题沿用英文简短动词格式，例如 `fix: reject stale approval tickets`。建议允许维护者用 Squash 合并。

涉及授权路径、命令、审批或日志的修改，应测试拒绝路径。不要扩大默认授权、提交凭据、私人会话、.trial 内容或本机配置。请使用合成夹具。真实模型实验会产生费用，无需为普通 PR 运行。维护者审查外部代码时，请勿在带凭据的环境直接运行未审核脚本。
