# ACI-0283 / VR-028308 环境阻塞诊断

执行：codex@host（本候选实施者）；时间：2026-09-27T10:05:55.248Z。这是诊断，不是独立复核，不修改候选 a809f98a、历史报告或审批。

VR-028308未发现新代码级阻断，BLOCKED来自缺少独立真库/真实运行证据。拒绝把实施方25/25直接当作独立通过是正确的；“WSL无PostgreSQL工具”仅覆盖PATH与标准安装目录，未覆盖上次实施测试的私有解包目录。

本次只读实测：设置LD_LIBRARY_PATH后，psql和postgres均返回16.15，pg_ctl报告no server running。二进制在 /home/chenyu/.cache/aci0283-repair-pg/runtime/usr/lib/postgresql/16/bin；动态库在 /home/chenyu/.cache/aci0283-repair-pg/runtime/usr/lib/x86_64-linux-gnu；旧隔离data目录仍在。工具未系统安装、未加入PATH，上轮结束专属服务已停止。这不是必须依赖Docker才能运行的测试。

交接缺口由实施方承担：候选保存了真库测试器与原始结果，并在身份规划中写前置目录结构，但缺少随候选可还原的环境准备/启动入口。私有启动脚本 C:/Temp/aci0283-repair-20260927/pg-setup.sh 未作为完整复核交付；实施者关闭临时服务后，复核者只查PATH/标准目录，误以为没有可用真库工具。

下一步收敛：保持同一候选，不做无关返修。非实施AI检查本机已解包二进制来源，使用新的独立数据目录/合成数据库、受限Unix socket，在候选内运行 test-platform-admin-bootstrap.py --workspace <exact候选树> --postgres-root <专属PG目录>。运行目录要求runtime和socket，测试器当前使用55438及角色clinic_int；新目录应独立初始化而不是复用实施方测试结果。先核对端口/socket和所属进程。设置LD_LIBRARY_PATH及Node PATH，构建同候选验证器；保存实际命令、原始输出/退出码，另行验证矩阵负例。

真实Dex PKCE/TOTP及真实Compose恢复尚无证据；本机真库结果不能替代这些。复核报告应将数据库可运行但未独立验证、Docker daemon不可用和Dex/MFA未验证分别记录。环境缺失按既有合同取证，不移动验收标准，也不让实施者签独立PASS。Provider/KMS/浏览器保留已有未验证边界，是否阻断本工单具体审批范围必须引用既有验收条款，不因本次诊断新增要求。

本次未启动数据库、未安装新组件、未调用远端服务、未更改生产代码。历史VR-028308原件不改写；其环境描述以本新增现场证据补充。保持AWAITING_VALIDATION、GO_LIVE_WITHHELD、GL-OBS-5DAY及AP-028301待审批。
