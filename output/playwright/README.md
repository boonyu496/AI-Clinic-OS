# 合成端到端走查辅助脚本受控归档目录（Synthetic Playwright Walkthrough Archive）

- 归档状态：`FROZEN_SYNTHETIC_TEST_HELPERS_ARCHIVE`
- 适用范围：仅供北京合成云测试主机（`82.156.85.60` / `154.8.237.187`）回环及 SSH 隧道端到端走查与探针复现
- 安全等级：`NO_REAL_CREDENTIALS / SYNTHETIC_ONLY`
- 治理约束：**禁止物理删除或原地篡改本目录已由工单绑定的文件**。部分脚本已由 `ACI-0254`、`ACI-0257`、`ACI-0258`、`ACI-0261`、`ACI-0264` 的 `AgentOutput` 或 `ValidationReport` 记录受控哈希（`repo://output/playwright/...`）。

---

## 目录治理规则

1. **零明文凭据**：所有测试运行器均通过环境变量（如 `ACI250_EMAIL`, `ACI250_PASSWORD`, `ACI0257_SSH_IDENTITY_FILE`）或动态参数注入，严禁在脚本中硬编码密码、Token 或真实私钥。
2. **只读探针与受控动作**：探针脚本仅允许执行只读检查（GET / 数据库 SELECT），任何涉及写入的步骤均必须有前序所有者审批及工单授权记录。
3. **不可作为生产发布工件**：本目录所有文件属于研发测试与走查复核证据支持物料，严禁打包进生产镜像或在生产环境执行。

---

## 全量子目录与文件清单（SHA-256 台账）

### 1. ACI-0250: N3 合成医师登录后 P0 走查辅助
| 相对路径 | 文件说明 | SHA-256 哈希 |
| :--- | :--- | :--- |
| `aci-0250/login-password.js` | 登录表单自动填充辅助（读环境变量） | `9455f29542caa5505f7a9fd4d5654ec3233de3cd3b9eef883ac027b1e6da8cbe` |
| `aci-0250/playwright-cli.json` | 浏览器回环 host-resolver 规则配置 | `4a6e799c0808a82f31ed7c50321e9f6d4f766cd0daa613f410a22309fa2619a6` |
| `aci-0250/route-loopback.js` | 网络路由回环截获脚本 | `83b494db7e12e59974e57c0d3d5f0165c76458a20298dcfbd51b2b24629a4ddf` |
| `aci-0250/secret-safe-login.cjs` | 敏感词脱敏安全登录驱动器 | `bbfbc4dab491744f07340bd383ed2806347f7be62c9bc834bc00dfb3f34edfc6` |

### 2. ACI-0251: 医生端 Quick Visit 与病历确认 P0 走查
| 相对路径 | 文件说明 | SHA-256 哈希 |
| :--- | :--- | :--- |
| `aci-0251/diagnose-login-shell.cjs` | 登录壳层诊断探测 | `2b2cdfbc28ac732c661f1f1af687661b8f2b889b04a33a70025e3dd0826fd3a7` |
| `aci-0251/load-and-run.cjs` | 走查环境装载驱动 | `c969e372ff29126519a903bc4b32af2da7e3bdd3be810fa1ebb2be9360fa7853` |
| `aci-0251/secret-safe-p0.cjs` | 核心 P0 接诊流程 Playwright 脚本 | `a1c1229a3c6ddbc1ca03b15897acd33199a693b076e26ea937a673000163d506` |

### 3. ACI-0254: 生产 OIDC 重打包验证辅助
| 相对路径 | 文件说明 | SHA-256 哈希 |
| :--- | :--- | :--- |
| `aci-0254/login-shell.cjs` | 登录墙可见性与重定向只读探测 | `c58c076790897597376195d157613444e8d535b1472b9323e8571266e78e4c28` |

### 4. ACI-0256: 诊所 ERP 作用域对齐探针
| 相对路径 | 文件说明 | SHA-256 哈希 |
| :--- | :--- | :--- |
| `aci-0256/after-check.sh` | 部署后状态检查脚本 | `f3be8eacdadfc12501c6c6c69cea564f70cc9009a77026adb6985e52eaa500cc` |
| `aci-0256/align-clinic-erp.sh` | 环境变量作用域对齐检查 | `742363a7294e8683a7c56634d6cce9a474143a5d79b0102c9f25549aa5005977` |
| `aci-0256/counts.sh` | 数据库记录数只读核对 | `84860f77feacd2c0f9c9ff767fbbe0f536bb331f28c282974cb1c7e93c863492` |
| `aci-0256/inspect-clinic-erp.sh` | ERP 端口与容器映射状态自检 | `34124a7e17334e44c6115620ae94d61d35c80fa1a93c5720ade391f4daceebd9` |
| `aci-0256/load-and-run-get-only.cjs` | GET-only 收费状态只读读取 | `8298b8cb2c35f2a2e4484fb86c317b2fc1f2b99524334ea786a684471193dc8b` |

### 5. ACI-0257: FEFO 药品单位计量修复探针
| 相对路径 | 文件说明 | SHA-256 哈希 |
| :--- | :--- | :--- |
| `aci-0257/REVIEWER-LIVE.md` | 复核者限权 SSH 连接指引 | `4d0243dee4691728b5ad24451e213da4abc7be1dcbfa045d02c3a572d9029a8d` |
| `aci-0257/after-check.sh` | 修复后状态核对 | `fe5f98e9423393f16698154a32097ad98f0541e9ba77fcf535329be4c507cf1a` |
| `aci-0257/apply-item-uom.sh` | 试验性单位调整脚本 | `1dc2bd9a86e07b25f2dacb79c5e2c092072d61a99f61586b8724b0c8b5ee61c1` |
| `aci-0257/bench-add-pian-uom.py` | Frappe Bench UOM 写入（受控） | `0ed28852934ae325558ca6da9e29a978a762e7b1d0c909dca5764cdb652131a3` |
| `aci-0257/counts.sh` | 数据库计数自检 | `c07e4ec1ef1dd9390301a0b64a9cecba74c9638fbcf28db6fa8dd35f76d3f5e4` |
| `aci-0257/load-and-run-get-only.cjs` | GET-only FEFO 批次获取 | `82a3d2818929008fcc4701bdf6c2d4e55b9e4a0506717f00ac17f1cf08cdc2b9` |
| `aci-0257/probe-item-uom.sh` | 药品单位定义探针 | `05bfb7b95a1f6e86ee8250793bb24873fcdeccf035179a6eb37b7eb4bb8a8640` |
| `aci-0257/reviewer-forced-command.sh` | 复核者限权命令包装 | `aa9e7c631067734bcc55adb3ec0ff7e3f57e8e38b77817925e3674fb3467096f` |
| `aci-0257/run-bench-add-pian-uom.sh` | Bench 执行封装脚本 | `6e22024fc73c1bea3105b33acbfb747947a37720f7d67433486a1f684c80309c` |
| `aci-0257/verify-hashes.cjs` | 辅助脚本哈希核验器 | `a5525bf5d30cb861457a25f531038cc038ca483c02aba2bb9047aed8cf2e1c5e` |

### 6. ACI-0258: 合成 P0 剩余写入演练失败关闭验证
| 相对路径 | 文件说明 | SHA-256 哈希 |
| :--- | :--- | :--- |
| `aci-0258/OPERATOR-LIVE.md` | 操作说明记录 | `8b3acef9224051325ebd2188c6f6b0676bc194f644ad88562d613918a7c6f918` |
| `aci-0258/counts.py` | Python 数据库行数只读核查 | `7dfd1cdb732bcc3bc8e3fdc1050575a9184c6af4b69989ddbe8968bdbaf3ef75` |
| `aci-0258/counts.sh` | Shell 数据库行数只读核查 | `84860f77feacd2c0f9c9ff767fbbe0f536bb331f28c282974cb1c7e93c863492` |
| `aci-0258/load-and-run-remaining.cjs` | 剩余写入走查驱动 | `0cc5bdb4884d9a181fd153dc1aad6733be1eb40ca3306d7a2773cfdaaad8f24d` |
| `aci-0258/remaining-p0.cjs` | 剩余写入失败关闭验证脚本 | `23630d62cf97351c943b04a186d220847c7ecdbce93f7f890f52ab7bea64fb64` |

### 7. ACI-0261: 跨日恢复后合成接诊收费发药与库存过账走查
| 相对路径 | 文件说明 | SHA-256 哈希 |
| :--- | :--- | :--- |
| `aci-0261/OPERATOR-LIVE.md` | 操作员现场执行记录与边界约束 | `2e955f208d847ac13eafb31e2ae8334436aeb5a60d0e0cdd6c722d600a871fc4` |
| `aci-0261/charge-status.py` | 收费单状态只读探针 | `e5ba72500c6c88d4c6c3997048976bb4db04f8e941d3223f2244ea63b6854447` |
| `aci-0261/counts.py` | 数据库表计数探针（Python） | `7dfd1cdb732bcc3bc8e3fdc1050575a9184c6af4b69989ddbe8968bdbaf3ef75` |
| `aci-0261/counts.sh` | 数据库表计数探针（Shell） | `84860f77feacd2c0f9c9ff767fbbe0f536bb331f28c282974cb1c7e93c863492` |
| `aci-0261/host-probe.sh` | 主机连通性与容器状态探针 | `bc7ef336598da53c74e2749d419ce91fd1322e3d845c01c6a3036c2d90920585` |
| `aci-0261/load-and-run-remaining.cjs` | 恢复后收费/发药走查驱动 | `2fb914bc43119339094841d2d0c835b5578d5a4f5ca80f5ac90bd2c46463a135` |
| `aci-0261/ready-keys.py` | 预检秘钥状态探针 | `47393854eaf7e2d7a4a8e2dc33263dcaf838c34071f1417cc4657a3b10f38a80` |
| `aci-0261/ready-run.sh` | 预检运行入口脚本 | `c1bd57b89564567766d1ec781ce12d1d70f60159a439d8ecd5d4fe8a70149ffc` |
| `aci-0261/remaining-p0.cjs` | 合成发药核验与 ERP 扣库走查脚本 | `b0dade564801690a9bb763441e0ceec2698d59fe1a5805c1c2e1ef4f6c175e08` |

### 8. ACI-0264: 已扣库合成接诊最终完结走查（Encounter Completion）
| 相对路径 | 文件说明 | SHA-256 哈希 |
| :--- | :--- | :--- |
| `aci-0264/complete-p0.cjs` | 完结接诊操作 Playwright 脚本 | `35ac7cbf7842e07987ce87a6d34db1ab65c77f00d0c295f9a67a09f370a6d36b` |
| `aci-0264/load-and-run-complete.cjs` | 完结接诊走查装载驱动 | `5fec8139abb43529e02abc608527408db6a789f966301b22e3a24af43291a872` |
| `aci-0264/probe-db.cjs` | 完结接诊状态前后比对数据库探针 | `e08d4c1324ebd346d06cb4f8ed1fc04ebe4830e875886444a313b2f192f72dc5` |

