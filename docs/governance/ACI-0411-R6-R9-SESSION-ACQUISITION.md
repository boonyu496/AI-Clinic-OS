# ACI-0411 R6-R9：取得新原生会话的修正方案

状态：`DRAFT / PLAN_CORRECTED_AWAITING_INDEPENDENT_REVIEW`。本次是 owner“请修正会话取得方案”的方案返修，不是新登录、旧取证重试或生产授权。认证执行器尚未实施，不能称可执行软件通过。

## 1. 修正对象与唯一选择

R6-R8 的固定原件已由 R4 合法收尾删除，见 `.agents/work-items/evidence/ACI-0411/r6-r8-execution/root-cause.json`。保留原 PASS、缺失原件、已停止 manifest/两批准和全部失败记录，不修改旧常量寻找其他 session，不重建同名原件，不扫描 cookie/cache/DB/Redis。

唯一新路线：**在另行确认的独占 Administrator 认证窗口内，以现有声明凭据走一次原生密码登录；原 UID1000 运行原采集器；最后以该次新 SID 发起原生 POST 登出并核验身份拒绝。** 不再依赖任何上轮临时会话，不要求 owner 查文件或粘贴 SID/密码。独占窗口无法确认时不登录；不以临时改会话策略、关闭 MFA 或注销其他账号来制造该窗口。

原停止执行的 `aci0411_permission_6daf82c6a64443909ce6e7eb` 和唯一 parent 均不复用或换名重试。本路线须作为关联该失败的新受控后继，在实际认证执行器实施、独立复核和 owner 确切批准后，冻结新的 source/review/context/nonce/私有路径/窗口。当前不分配执行 ID、不生成截止时间或 APPROVED。

## 2. 本轮已取得的事实与未证明项

经营机 `154.8.237.187`，固定 backend `clinic-os-production-operations-erpnext-backend-1`。本轮通过既有 SSH 路径读取六份当前安装源码和声明凭据文件元数据，容器源码读取使用现有 UID1000；没有 ERP HTTP、密码内容读取、session 查找或 DB/Redis 调用。原始源码证据在 `secure://local/ACI-0411/r6-r9/installed-auth-source.json`，raw SHA-256 `bbd21387dea1318340541906f7a0875aba31a17dcf9885059e93acf427f73bd8`；公开摘要在 `r6-r9/inspect-auth-summary.json`。

| 项目         | 已核事实                                                                                                      | 边界                                                                  |
| ------------ | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| 声明凭据来源 | `/etc/clinic-os/erpnext-admin.env` 存在，root/0600、普通文件、单链接、无路径 symlink、大小在8KiB内            | 未读内容，字段是否存在/是否有效未证明                                 |
| 登录         | 安装版 `LoginManager.login` 会检查禁用密码登录、口令到期和2FA，并调用原生触发器、清用户cache                  | 当前这些策略值及动态 hooks 副作用未证明                               |
| 共享会话     | `clear_active_sessions` 受 conf/DB 的 `deny_multiple_sessions` 控制，后续还使用 User 的 simultaneous_sessions | 没有“Administrator 总获豁免”的依据；当前策略和其他session数量未知     |
| 登出         | 当前 `frappe.handler.logout` 明确只允许 POST，内部对当前 SID 调用删除会话，再调用原生注销触发器/提交          | GET 登出方案错误；原生副作用不能宣称零 DB/cache 变动                  |
| 身份核验     | `get_logged_user` 是非Guest whitelist；Guest 会在调用函数前被拒绝                                             | 不能要求登出后一定返回200/Guest；拒绝也不等于已查证所有会话表/缓存    |
| 生命周期     | 安装版从 System Settings 取得 session_expiry，缺失时源码回退240小时                                           | 实际设置未知；原生登录不等于短时服务端 TTL，删除文件不等于 token 失效 |

安装源码关键承诺：auth.py `30783d5d…`；sessions.py `6bf965d9…`；handler.py `e6b9eca7…`。完整六份 raw hash 以公开摘要为准。后续必须复核安装源码仍匹配，不用上游 moving branch 冒充当前证据。

## 3. 前置门禁与凭据传递

1. 实施并由非实施者复核本路线的认证执行器、控制面输入与失败/清理测试。本计划批准不能直接变成执行批准；旧 VR-041118/119 不覆盖新的 POST。
2. 在新的 owner 确切决定中明确确认独占 Administrator 认证窗口及原生登录/登出触发器、cache、会话、认证审计副作用。当前共享会话安全和策略值仍未证明；独占窗口是执行前的外部运维前提，不是已验证事实，不承诺“登录不影响共享会话”。如无法确认，保持关闭，不能猜 false 或默认安全。
3. 新执行 source/review/helper/原九份采集源码、scope、三个原输入、10服务/3worker/19source context、唯一 nonce/私有路径与整份 manifest 都固定绑定。新窗口采用该次明确决定 UTC epoch+1800；不沿用或延长16:35:24的旧窗口。上下文漂移、缺失或审计准备失败均在 HTTP 前停止。
4. 只有原 host operator 在门禁成立后读取上述唯一 root 私有文件，受限解析唯一 `PROD_ERPNEXT_ADMIN_PASSWORD` 字段；不执行 shell source/eval，不扫描替代文件，不选择其他变量，不复制整份文件。文件可能含其他变量，不能声称它们未进入受控解析内存；不得导出它们。重复/空/非法格式或超上限字段失败，口令上限以安装实现为准。
5. 选出的单一口令值只经 SSH/dedicated process 私有 stdin 传给现有容器 UID1000；不入 argv、env、普通日志、repo 或私有回执。凭据既有文件不改、不重置。UID1000 执行不能换 root；host 原 operator 不变。

## 4. 固定原生请求顺序

只走容器回环 `127.0.0.1:8000`、Host `erp.internal`，不跟随重定向，不启用外部代理、不接受替代 URL。

| 阶段       | 方法与路径                                                   | 判定                                                                                                                            |
| ---------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| 新认证     | 一次 POST `/api/method/login`，usr固定Administrator          | 状态/JSON/唯一SID cookie符合合同，不能把200的MFA/口令重置挑战当成功；不自动提交OTP、重置或降级                                  |
| 身份绑定   | GET `/api/method/frappe.auth.get_logged_user`，只携带该新SID | 必须实际返回Administrator，否则不运行采集器                                                                                     |
| 观察       | 原 `permission_execution.execute_guarded`                    | 原正常54 GET、最多64、120秒、32MiB及前后配置/代际/私有receipt不变；不合并认证与历史证明                                         |
| 仅本次登出 | 一次 POST `/api/method/logout`，只携带该新SID                | 不传其他user、不用force/clear_sessions；保留原生CSRF检查，不能设置ignore_csrf、伪造Origin或绕过验证                             |
| 登出核验   | 用同一旧SID GET身份接口                                      | 按已核Guest whitelist规则验证拒绝；只认可预定的未认证/PermissionError合同，不将网络错误、任意403/500或仍返回Administrator当成功 |

正常总请求58：56 GET +2 POST；认证最多4次，原采集最多64，总最多68。每个认证响应限16KiB，不保存错误正文/Cookie或CSRF值；各认证HTTP有独立总时限（实施器需具备可验证的父进程/进程信号截止，而非仅socket idle timeout）。原取证子进程watchdog只终止本次子进程，不碰ERP worker。

原生 CSRF 策略保持：该新会话未产生 csrf_token 时由框架原规则判定；若框架要求但执行器没有合法token，则本次登出失败，记录清理未确认，不能尝试未审接口取得token或绕过CSRF。不得把正常路径预计能登出写成已实测。

## 5. 审计与不确定结果

新私有 parent/leaf 为 UID1000/0700，SID文件与started/failed/result均0600、O_EXCL/O_NOFOLLOW、fsync/读回；host source只装入新独立root只读bundle，不改worker/vendor/dist。不创建旧路径。开始审计或单次claim失败零HTTP；准备/认证/采集的失败claim都保留，不能换目录复试。

拿到唯一明确的新SID后立即把它保存到该次私有文件并标注仅属于本次操作，随后才进入身份/采集步骤。即使身份或采集失败，仍对这个已知新SID尝试一次原生POST登出。清理属于已批准的独立尾段，不能因业务观察截止而省略；须另设有界时间，不是续期取证。

连接可能在服务器登录成功后、客户端收到SID前断开：记录 `SESSION_CREATION_OUTCOME_UNKNOWN`，不能写“未创建session”。没有明确SID时不得猜、枚举或全账号注销；保留事件/时间/correlation与未知状态，交受控运维处理，不能重试登录。

已知SID的登出/核验失败、CSRF拒绝、被中断或无法确认清理时，结果为 `SESSION_CLEANUP_UNCONFIRMED`，保留仅本次0600凭据与失败审计供另行批准的定向收尾；不回传SID，不返回成功，不删证冒充清理。登出及同SID未认证核验均成功后，才删除本次匹配inode/owner/nlink/字节的私有SID副本。清理记录写失败同样不报成功。

此路线不声称服务端短TTL，执行器不提供主动撤销其他SID或全账号logout选项。然而原生登录仍可能按策略处理同账号旧session；owner须在独占窗口中明确确认没有必须保留的共享Administrator会话，无法确认则不登录。当前并未证明该前提成立，不能以“我们只发送自己的SID”声称共享会话不会受到影响。

## 6. 实施验收与交付边界

下一认证执行器必须测试：未批准/未知独占窗口/漂移零HTTP；只选声明字段且不泄露；一次POST登录；重复/缺失/非法SID及超限；200挑战/302不跟随；登录成功后超时未知结果；原54链的UID1000/POSIX回执；POST登出及预定Guest拒绝；CSRF/500/网络错不报成功；已知SID失败尾段和未知SID不枚举；准备/完成审计写失败；watchdog与不可重试；原件、其他session和冻结软件不改。

实际执行时还必须有外部host/source/mode/nlink/receipt读回前后witness，保留运行原件，交其他AI独立复核。模拟HTTP只证明执行器合同，不证明真实密码、MFA、CSRF、有效期、策略或session清理。

本次仅交付方案修正与安装源码/凭据元数据只读证据；没有新认证执行器、没有登录/登出/collector调用。未跑认证单元或ERP/E2E，因为没有实现或执行；旧软件测试保留，不为文档改动重复。没有新产品API/迁移/依赖/权限策略变更，Medplum/ERP数据归属与临床确认不变。

ACI-0411仍 `AWAITING_VALIDATION`，ACI-0400五项 `NOT_SATISFIED`，历史 `BLOCKED`，`GO_LIVE_WITHHELD`。
