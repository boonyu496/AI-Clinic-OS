# ERPNext / Marley synthetic lab (not provisioned)

状态：`REGISTERED / NOT_PROVISIONED`

`third-party-reference/versions.yaml` 把 ERPNext/Marley 的运行时门禁定为**自定义镜像构建**（Frappe `v16.31.0`、ERPNext `v16.32.0`、Marley `v16.5.1`），再做应用安装、迁移和 REST smoke。本仓库没有已验证的公共 all-in-one 镜像 digest。

ACI-0144 因此**不启动** ERPNext/Marley 容器，也不把内存假适配器称作第三方集成。开通步骤（另一切片）：

1. 按锁定 tag/commit 构建不可变镜像并记录 digest。
2. 仅绑定 `127.0.0.1`，合成租户/诊所数据，密钥不入库。
3. 对现有 ERP adapter 做认证、权限、幂等、失败与对账 live 测试。
4. 由非实施者独立复核；不得部署到 `clinic-preview.boonai.cn` 或生产。

回滚：不创建本目录之外的卷；未构建的镜像保持未启动。
