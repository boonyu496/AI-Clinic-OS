# ACI-0411 服务 worker 驻留缓存取证器

状态：**IMPLEMENTED / SOFTWARE-TESTED；ERP_RUNTIME_PHASE_NOT_COMPLETED**。
这是 ACI-0411 的部署前安全复核候选，不是已完成的实际权限取证或生产部署。
同一工单继续执行运行阶段，不能因为代码复核通过就把 ACI-0411 整体签收。

## 用途与边界

小诊所库存单位核对前，避免把“查询为空”误判为没有历史。设施在真实服务
worker 内只观察已经驻留的 `app_hooks`、`server_script_map`，不调用
`get_hooks`、`get_server_script_map`、`get_value`，不连接 DB/Redis，不执行
hook/脚本，不改变库存、权限或临床数据。

使用 Gunicorn 标准 `post_worker_init` 和 `post_request` 钩子，没有新 HTTP
端点、平台 app 安装、迁移、vendor 修改、monkeypatch 或 debugger 注入。
[官方接口说明](https://gunicorn.org/reference/settings/#post_request)。
现有配置若已有同名钩子，必须逐项审查组合；本目录配置不能直接覆盖它。

观察仅响应固定 Host、无 query 的
`GET /api/method/frappe.auth.get_logged_user`，要求短时 HMAC 证明。
服务端受保护 manifest 固定 scope、原库存用户、目标 DocType、方法投影与缓存
前缀；HTTP 不能提交任意 user/method/cache-key。一次 run 最长 30 分钟，准备器
默认 15 分钟，每 worker 最多 64 条。密钥在私有文件/内存，不进入回执或日志。

按已核 Frappe `ClientCache.cache` 布局，在其锁内复制指定驻留值。MISS、过期、
placeholder、未知布局、连接不健康、大小越界均不能成为有效完整性证据。
文档 hook 的 tuple key、wildcard 和原始顺序保留，不能默默漏掉 tuple 入口。
每条回执有 PID+进程启动 tick、generation、manifest hash、nonce 和签名，
使用 `O_EXCL/O_NOFOLLOW`、0600 文件和 0700 目录写入；失败不算取证成功。
观察器启动/写入失败只报静态诊断错误，不阻断已经完成的原生只读请求。

这仍是**worker 驻留值样本**：不声称 DB 新鲜度、全局原子快照、旧409时点、
请求 local 的 doc_events 展开或所有400要求已经核证。锁只约束配合该锁的本地
写路径；跨进程、Redis invalidation 延迟和不经该锁的对象修改未被证明不存在。
两次投影相同和各 worker 投影一致不能证明观察间隙内无变化。

## 本轮实际验证

```powershell
python -B infra/operations/aci-0411/test_worker_snapshot.py
```

11 个顶层测试，含 11 类对账失败及 MISS/过期反例。Linux-only：

```sh
python -B infra/operations/aci-0411/linux_fixture.py
```

实际使用隔离 Gunicorn 23.0.0、2 worker、2 thread 和合成缓存，8 次 HTTP GET
全200，两 worker 签名回执、外部 `/proc` 子进程清单和身份响应逐请求对应。
验证 0600、拒绝已有文件覆盖、拒绝宽权限 manifest/回执目录；临时进程组与文件
正常清理。**该 fixture 没有导入 Frappe，也不是 ERP worker 运行态证据**。
既有 ERP 3 个 Gunicorn 进程的 PID/start-tick/命令摘要在测试前后相同，不能由此
推导其缓存不变或业务状态完整。首次系统 Python 缺 Gunicorn、第二次配置加载早于
`--pythonpath` 的失败原始 stderr 保留；已用既有 venv 和显式配置 import 路径修复。

## 部署前必须完成的复核

按根 AGENTS 与多 AI 协作制度，高风险候选须其他 AI 独立逐文件复核，实施者不作
最终验收；410 已签收不等于新增取证器获准部署。先审 ADR-050、全部代码、源布局
绑定、回执协议、权限/隐私、并发与故障，再由 owner 对 exact SHA 决定部署。
当前没有安装、reload、重启或修改 ERP 启动参数。不得绕过这一门禁称已完成411。

部署包使用 clean exact source 的本目录文件，绑定 source/tree、每个文件 hash、
实际 ERP image/container generation、原启动配置与回退副本。只挂载独立不可变诊断
目录和私有 run 目录；不覆盖 `/app/dist` 或第三方源，不改既有 image revision。
在原 Gunicorn 启动参数上明确增加本目录配置，保留当前 worker/thread/timeout/
bind/chdir/app；先检查是否已有配置/同名 hooks。独立复核要审实际启动差异，不能
把文档中的旧 entrypoint 声明当成运行态参数证明。

## 同一 ACI-0411 的运行步骤

1. 按已接受400原件与401原用户原件及其原始 hash，运行 `prepare_run.py` 创建
   全新私有 run。参数为 `--contract --subject --contract-sha256 --subject-sha256
--root --generation --cache-prefix --site-host`。缓存前缀和 Host 须由维护方核对
   同一站点；不得填通配值或猜测。准备器只写自己的全新目录，不安装或查询 ERP。
2. 取得独立安全复核和 owner 部署决定后，按审定差异装入服务。若需 reload，
   这是**新受控 generation**，只能证明新时点，不能追认409的旧进程/缓存。
   不主动清理、失效、预热缓存；正常身份 GET 的框架行为与观察器行为分开记录。
3. 用已有授权原用户的短时 native session，写入私有0600 `{"sid":"..."}` 文件。
   运行 `native_collect.py --manifest PRIVATE --session PRIVATE --port 8000
--count 16 --out PRIVATE_TRANSCRIPT`。它只发固定回环身份 GET，不登录，不扫描
   凭据，不跟随重定向。Cookie/proof 不落回执。未命中所有 worker 则保留缺口。
4. 维护方独立记录实际 master 所有 worker 的 PID/start tick 与 generation 在
   窗口前后清单，形成 inventory 的 `workers/before/after/generation/
observer_source_sha256`。不能仅用“自己注册的 worker”证明没有遗漏。
5. 运行 `verify_receipts.py --manifest PRIVATE --transcript PRIVATE --inventory
PRIVATE`。要求全部注册、请求与回执一一对应，原生身份一致，全部 worker
   存在且未换代，缓存健康未过期且投影一致。过期 run 可离线验证历史回执，
   但不能重新启用观察器。结果仍不自动授权历史读取。
6. 对照400五项逐项补齐当前角色/权限与脚本来源 hash，以及后续完整历史读取的
   一致性方法。未知不可填空，fixture 不可替代。完成真实 ERP 原件后，在同一
   ACI-0411 交最终独立复核；未完成不得把整个工单标成 ACCEPTED。

## 回退、隐私与运行成本

到期后观察器自动停止采样。运行验收后删除该 run 的 session/key，保留经审计的
私有原件/hash；敏感原件生命周期按批准的证据保留策略执行，不能公开提交。
需要撤回时恢复此前冻结的 Gunicorn 配置/参数并按同一授权窗口 reload，保留旧
source/image，不清 DB/Redis、不重建业务数据。新旧进程内缓存不能“回退”为旧值。
只有明确诊断 GET 增加两份小范围投影和私有 fsync 开销；其它请求不采样。
没有新数据库、队列、服务、依赖、临床导航或产品用户步骤。
