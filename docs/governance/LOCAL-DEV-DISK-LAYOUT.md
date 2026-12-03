# 本机开发磁盘布局

状态：`BASELINE`（本机开发操作规则，2026-10-16 owner 要求写入制度）。

这不是临床安全、数据归属、发布或认证规则。它不改变处方确认、患者匹配、租户隔离、审计、已签收版本冻结，也不授权部署、数据库、Docker 或 WSL 迁移。执行入口仍是 `E:\Clinic-Work\README.md` 与其中的脚本；本文件规定放在哪里，脚本规定怎么创建。

## 为什么不把盘符写进宪法正文

`AGENTS.md` 只保留一句入口。盘符、目录和余量是这台 Windows 主机的操作约定，会随磁盘调整。写成临床 NON-NEGOTIABLE 会让每台机器、每个 AI 把临时路径当成医疗规则。

## 三块盘各自做什么

| 盘 | 用途 | 建议至少空闲 | 正式测试前硬门槛 |
| --- | --- | --- | --- |
| C | 系统和各 IDE 自己的程序。不放新的仓库副本。 | 10GiB | 3GiB |
| D | 唯一主仓库、pnpm store、测试临时文件。 | 20GiB | 10GiB |
| E | 新的隔离副本和归档。Ubuntu WSL 已在此盘。 | 20GiB | 建副本时 20GiB |

正式测试另需空闲内存至少 2GiB。建副本时内存至少 1GiB。建议余量低于上表时，先停止新建副本，按本文可清理类别腾出空间，不要降低脚本里的硬门槛。

固定位置：

- 主仓库：`D:\chengxu\Clinic Management System`。日常修改只在这一份上进行。
- pnpm store：`D:\.pnpm-store\v11`。
- 测试与缓存：`D:\Temp\ai-clinic-os-tests`。
- 新隔离副本：`E:\Clinic-Work\candidates`，用 `E:\Clinic-Work\New-ClinicCandidate.ps1` 从主库已有的完整 40 位提交创建。不复制主库未提交文件，不用 alternates。
- 需要 Git worktree 时：`E:\Clinic-Work\worktrees\<工单名>`。用完且工作区干净后移除。
- 可恢复旧副本的归档：`E:\Clinic-Work\archive`。
- 交接快照仍是 `C:\Temp\ai-clinic-os-handoff.md`。这是一个小文件，不是副本目录。

创建或测试 E 盘候选时，必须给 `Invoke-ClinicWork.ps1` 传入实际的 `-Repository`。省略时脚本默认跑 D 盘主树，不能把主树结果当成候选结果。

## 禁止

- 禁止在 `C:\Temp`、`C:\Users\*\.codex\worktrees`、`.cursor`、`AppData` 或其他用户配置目录新建完整仓库、clone 或 worktree。
- 禁止为了省事再复制一份 `node_modules`。依赖安装进正在使用的那一份工作区，包内容进 D 盘 store。
- 禁止修改用户或系统的全局 `TEMP`/`TMP`。缓存重定向只允许留在单次脚本及其子进程内。
- 禁止用 `rmdir /s` 或会跟随目录联接的递归删除处理仓库副本。工作区里的 `node_modules` 经常是指向主库的联接；跟随联接会删掉主库依赖。
- 禁止把 Docker 数据盘、WSL 磁盘、数据库、备份、`.ssh`、文档、IDE 登录状态当成缓存删除。
- 禁止删除仍有未提交或未跟踪内容的副本，除非先把这些内容归档到 `E:\Clinic-Work\archive` 并核对哈希。

## 已有 C 盘副本

下列目录在对应工单关闭、并且工作区确认为干净之前保留，不因为本规则追溯删除：

- `C:\Temp\c411`
- `C:\Temp\c411-runtime`
- `C:\Temp\c404` 至 `C:\Temp\c410`
- `C:\Users\陈雨\.codex\worktrees\bac2`
- `C:\Temp\clinic-aci0301-repair-448832a6`
- `C:\Temp\clinic-aci0362-review-329145c`
- `C:\Temp\clinic-aci0362-review-ad377a6`
- `C:\Temp\aci0363-file-recovery`

历史证据里出现的旧 `C:\Temp\clinic-*` 路径只表示当时的取证位置。文件已经不在时，不得为了“复原路径”重新克隆到 C 盘。

## 空间不足时可以清的内容

只在 C 盘建议余量不足、且下面类别确实存在时清理：

- 主库对象库里已经存在、工作区干净、且不在上一节保留名单中的旧副本。先 `git worktree remove`，目录已消失后再 `git worktree prune`。不要做对象库 `git prune`。
- `C:\Temp\vscode-stable-*` 这类安装解压残留。
- 一天以前的 `C:\Temp\DiagOutputDir` 远程桌面 `.etl`。
- `C:\Program Files\Netease\GameViewer\log` 里的 `log_file_picker_*.zip`。这是日志包，不是程序。
- npm、pnpm 和浏览器缓存。
- 其他工具可重新安装的 `node_modules`。删除前确认不是主库，并且不跟随联接。

没有定时清理任务。一次清理结束后，在 `AI-HANDOFF.md` 写明删了哪些路径、保留了哪些路径、清理前后的可用空间。
