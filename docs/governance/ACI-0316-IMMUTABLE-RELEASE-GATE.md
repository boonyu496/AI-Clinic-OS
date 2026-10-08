# ACI-0316 / W02 不可变发布与正式站回执门禁

状态：IMPLEMENTATION_CANDIDATE / AWAITING_VALIDATION；非生产就绪。依据ACI-0313最终方案W02，映射REL-01/REL-02，B0不新部署业务。

直接所有者指令已签收ACI-0315 exact 724535d4d97611a9b987d387ce97cf0ab66cbbef为AP-031501，核VR-031501与88原件路径。新W02候选保留全部859业务路径、9接受项、W00门禁和原VR/AP；隔离实施，不覆盖共享业务/index。

实现与操作合同见[发布入口README](../../infra/operations/release/README.md)；manifest严格schema见.agents/schemas/release-manifest.schema.json。新增工件载体是现有production目录内Dockerfile，不新增部署服务；production命令必须实际读运行程序和正式站资源，不能靠image ID或health200推断完整性。

验证矩阵包括：脏树/HEAD不符、漏接受项/旧业务路径、未签收后继、错误source-revision/目标/镜像、web与/app热补/额外代码、未应用迁移、未授权配置、可写root或/app覆盖、篡改批准/证据、过期/错角色签名、缺备份恢复/生产复验、审计失败、超时成功后的回退与回退失败。所有模拟回执均标本地合同证据，不能称真实生产验证。

本轮实际测试结果、exact Candidate/Parent/tree与文件指纹以工单evidence及handoff为准。Docker daemon不可用；不启动或改变用户Docker/WSL/云主机。真实Docker构建/Compose切换/远端CI/受保护分支/公钥托管/备份恢复/知识规则临床会签/正式站回读仍待。源历史AP冲突保留；不继承其生产成熟度，也不把W00总账v1保守拒绝结单改写为已上线。
