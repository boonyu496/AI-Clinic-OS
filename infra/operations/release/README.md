# W02 不可变发布入口（ACI-0316）

状态：IMPLEMENTATION_CANDIDATE；只完成本地验证后交独立复核。B0不部署业务。实际镜像、目标主机、密钥托管、回读、回退与远端必需CI状态未验证。

本模块是一条 build → deploy → verify 状态机，服务于小诊所：避免签收功能漏发、旧标记、新包错目标和运行热补造成事实不一致。没有新增服务、数据库或业务平台连接；Medplum、ERPNext、知识、权限与临床会签的既有所有权不变。生产命令须取得独立技术复核、所有者签收及另行具体部署授权。

## 1. 构建候选包

```text
node infra/operations/release/release-production.mjs build --source <完整40位SHA> --release <新release_id> --versions <绝对路径versions.json> --out <仓库外不存在的绝对目录>
```

命令先拒绝脏树或HEAD不符、接受项漏入和未经签收后继，再仅以 git archive 的exact Git对象作为Docker上下文。忽略文件、旧dist、node_modules和主机env不会混入源码。构建web工件载体和production Integration镜像，记录实际image ID、docker save文件SHA-256、web字节及完整/app程序与依赖字节，包括内部依赖符号链接；外部符号链接拒绝。web source-revision用实际源码SHA生成。无全局latest标签，不覆盖旧发布目录；失败包写BUILD_FAILED并不得复用。

versions.json只允许tenant_id、clinic_id和configuration/knowledge/rules的version、sha256；禁止凭据、病历或录音。configuration.sha256绑定实际主机clinical.env文件的字节hash，manifest只保存hash，不保存内容。knowledge/rules hash与版本须由实际读取与临床/知识审核证据绑定，软件测试不能代签。

本次W01整个apps/packages/services与锁文件共859路径受保护；另外保留W00脚本、schema、package和治理工作流原bytes。ACI-0315包含图7切片、药品导入基线及W00共9项。允许共享文件合法后继，但必须另建授权工单、独立VR、实际AP和保留原件的版本化新scope登记；当前未知或未登记后继一律拒绝，不能改旧tag或静默删除路径。

## 2. 真实发布前置证据

Linux root受控操作员使用以下固定路径；未装配保持拒绝，不由Agent生成真实密钥或凭据：

- /etc/clinic-os/release-trust.json：root所有且group/world不可写的Ed25519公钥清单。keys数组逐条绑定key_id、purpose、principal、public_key。每种角色密钥由授权负责人另行托管，不把实验室临时密钥用于生产。
- /etc/clinic-os/clinical.env 与 compose.clinical.yml：root所有、不可group/world写。env只在主机使用，错误日志不回显Docker/env/数据库诊断。
- /etc/clinic-os/release-versions.json：同versions格式，实际配置hash核对；知识与规则还需签名VERSION_READBACK及原始回读/审核证据。
- /srv/clinic-os/releases/<release_id>：新目录，manifest/静态资源/归档/精确镜像override验证后只读。/srv/clinic-os/current必须是指向既有受控release/web的符号链接；Nginx须预先授权配置为此入口。
- /var/lib/clinic-os/release-receipts/<release_id>：不可复用的回执目录；事件日志追加，不写患者正文或密钥。审计失败不开始切换；切换后审计失败仍尝试回退并明确要求运维介入。

旧站若仍是历史热补或非受控目录，不能直接作本命令回滚点。必须先核实际字节并在另行授权的W24发布准备中建立受控旧包/恢复点；本命令不自造bootstrap批准。

documents.json含source_acceptance_ref（仓库内精确构建候选的AP，含独立VR链）、approval、operator、backup、supply_chain、versions；verify阶段另含verification。各签名文档剥离signature后，以 canonicalHash(payload) 的UTF-8十六进制字符串作为Ed25519签名输入。payload必须绑定purpose/key_id/principal/subject_sha256（manifest.integrity_sha256）、target_environment、issued_at/expires_at。当前技术合同只接受24小时内签发且未过期的凭单；旧凭单不自动扩推到新包。临床会签和其他生产门禁仍单独适用。

| purpose                 | 必要内容                                                                                                                                                                                                              |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DEPLOY_APPROVAL         | 所有者principal、release_id、完整versions与全部required_items                                                                                                                                                         |
| DEPLOY_OPERATOR         | 实际执行者principal，独立于最终生产复核者；绑定同一manifest                                                                                                                                                           |
| BACKUP_RESTORE          | PASS、backup_sha256、restore_test_sha256、rollback_release_id、rollback_manifest_sha256、forward_compatible=true、database_policy=NO_AUTOMATIC_DOWNGRADE、write_stop_enforced=true；实际backup/restore/stop_write证据 |
| SUPPLY_CHAIN            | PASS；当前版本audit/sbom/licenses/security实际证据                                                                                                                                                                    |
| VERSION_READBACK        | PASS、完整versions、knowledge/rules实际回读与审核证据                                                                                                                                                                 |
| PRODUCTION_VERIFICATION | PASS、release_id、runtime_sha256、required_items、validation_principal、实际deployment_principal；API/browser/FHIR/ERP/audit证据                                                                                      |

evidence为按名称索引的{file,sha256}，file相对于documents.json目录；逐一读取原文件复算hash，越界/篡改失败。backup的两个hash必须与证据文件一致。签名及hash绑定证明材料不可被静默替换；证据真实性与临床授权仍需相应独立负责人实际执行。

## 3. 部署与回读

```text
node infra/operations/release/release-production.mjs deploy --bundle <已构建包绝对路径> --documents <实际批准及回执JSON绝对路径>
node infra/operations/release/release-production.mjs verify --bundle <受控包绝对路径> --documents <含独立生产复验的实际JSON绝对路径>
```

部署前核exact干净源、接受范围、包字节、精确AP/VR、签名批准、备份恢复/停写、供应链、版本与旧回滚包。只load指定归档，Compose override引用不可变实际image ID；应用rootfs只读，/tmp是受限tmpfs，/app及其子目录不可挂载覆盖。未变更第三方事实源或其镜像；本命令仅更新W01第一方web/Integration。

启动后先读容器revision及实际image ID、复制完整运行/app复算hash、读取integration_schema_migration的name/checksum，核实际主机versions与签名知识/规则回读。还逐个读取正式TLS域名实际web字节，防止主机路径正确而Nginx仍指错旧站。任何不一致均失败关闭。超时也视为可能已经成功，恢复旧应用/静态入口并复核旧运行字节；不降级数据库、不删除新增迁移。停写与纸质连续性必须由实际授权操作员维持；回退只证明应用恢复，仍需对账后决定恢复写入。

部署回读仅产出DEPLOYED_UNVERIFIED。只有不同于部署者的可信签名复验，绑定本次实际runtime hash与全部已接受项，并附API/浏览器/FHIR/ERP/审计原件，verify才写PRODUCTION_VERIFIED回执。该回执不自动等于整系统生产就绪或解除临床门禁。W00总账v1继续保守拒绝业务结单/后继状态，后续状态升级须采用另行审核的schema后继；不能借本命令绕过总账。

## 4. 本地检查与边界

```text
node --test .agents/scripts/release-gate.test.mjs
node .agents/scripts/check-release-gate.mjs
node .agents/scripts/check-request-fulfillment.mjs --base <完整Parent SHA>
```

新增immutable-release.yml直接执行前两项；原agent-governance.yml和package.json保留W00签收字节，避免把旧证据改成新PASS。合并保护是否要求新job、远端执行是否通过均须实证。本地临时Ed25519、临时Git仓库和模拟运行字节只验证合同与拒绝分支，不是Docker/主机/第三方集成/生产证据。

## ACI-0329版本2接受清单后继（DRAFT）

旧registry和manifest合同保持。新增 `node .agents/scripts/accepted-scope-successor-check.mjs` 只验证source evidence，绝不授权build。版本选择器必须检入；真实build/deploy仍经acceptedScope。activation=null时RELEASE_SCOPE_AWAITING_ACCEPTANCE；只有新工单独立VR/AP批准并通过控制字节/原件验证，受控metadata后继才能激活。正式构建源AP和所有既有生产签名凭单仍另行需要。详见docs/governance/ACI-0329-VERSIONED-ACCEPTED-SCOPE.md。

## ACI-0332 外部source接受原件根（控制后继DRAFT）

既有build/deploy/verify参数和manifest 1.0.0保持。新增documents字段：

```json
{
  "source_acceptance_ref": {
    "uri": "repo://evidence/final-ap.json",
    "integrity_sha256": "实际AP原字节SHA256"
  },
  "source_acceptance_custody": {
    "schema_version": "1.0.0",
    "root": "/srv/clinic-os/source-acceptance/实际source-sha",
    "index_ref": {
      "uri": "repo://custody-index.json",
      "integrity_sha256": "实际清单原字节SHA256"
    }
  }
}
```

示例是合同占位，不是可用凭单。授权操作员在源码外保存真实AP、独立VR及全部引用原件；index schema见.agents/schemas/source-acceptance-custody.schema.json（descriptor见$defs），files必须恰好覆盖引用图，index本身不在files。清单raw hash由同一manifest的DEPLOY_APPROVAL签名字段source_acceptance_custody_sha256绑定，不能用AP自产生生产签名。

Linux root所有、目录0555/原件0444、不可由非root替换的祖先、无软硬链别名与源码重叠；所有raw/self/source SHA/tree和主体/签名/备份校验保留。缺/错/可写/越界/IO失败拒绝且不会进入切换。deploy和verify调用同一releaseSourcePreflight。没有custody和签名digest时旧repo相对合同保持；只有一个模式字段则拒绝，不能静默降级。

本0332新控制需独立复核/所有者接受及受控控制版本激活；旧AP-032901不能批准本控制变化。此模式不替代真实versions、批次、恢复/供应链/操作或运行复验，不授权build/deploy。详见docs/governance/ACI-0332-SOURCE-ACCEPTANCE-CUSTODY-REPAIR.md。

## ACI-0333 selector2控制版本（DRAFT）

既有manifest和CLI保持；selector2保留原registry/base AP，prior_control_acceptance_refs列已接受控制义务，control_activation_acceptance_ref等待本新合同AP。控制源码/原selector/registry与全AP/VR/freeze/tag/tree/祖先和旧业务字节严格绑定，后继不漏旧mandatory项。原20当前暂定激活后23，不是发布已完成；没有独立新合同接受时RELEASE_CONTROL_AWAITING_ACCEPTANCE。见docs/governance/ACI-0333-CONTROL-SCOPE-SUCCESSOR.md。
