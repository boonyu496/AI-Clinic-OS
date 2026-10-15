# ACI-0408 W12历史预留读取前置证据核验

状态：DRAFT / OFFLINE_EVIDENCE_CLASSIFIER_AND_397_PLAN_REPLAY_SELF_TESTED / AWAITING_VALIDATION。软件核验器已实施、自测；实际完整历史读取仍为BLOCKED_PERMISSION_AND_SNAPSHOT_COMPLETENESS。W12/B1沿397离线计划、400原有五项补件合同及407未验证事项，不是历史/预留已核清或库存迁移。

## 签收407

AP040701按owner“ACI-0407复核通过，请签收，继续完成下一项任务。”接受Cursor VR040701/source2c033d8402371dd584463457ce26d384b5cafb52全38，parent/review_base94788bd3ff16cd57ee18ce53836d99664b7d34ee、treec83af9a44eac3fd82dbf131b50412d478ffd055f。只接受旧分包与SRE声明结构观察，原unverified及激活FAIL逐字保留。407初次SSH未保存exit/stderr等限制保持，不回写历史。408基于407证据HEAD7bf434c57c7a20a30c2eb0351751c3a39fc639f0。

## 实际离线结果

history-readiness.py是无网络、无凭据、无ERP框架和库存客户端的操作证据核验器，仅分类当前冻结观察。输入为400原始私有补件合同、401–407七个已接受范围观察、407来源关系及最小scope回执，分别核原字节SHA256、固定包集合、工单身份和原scope/三Item/单位。400合同hash回绑已接受sanitized-observations的private_artifacts，观察包逐字节等于固定base，407私有scope回执hash回绑其已接受公开观察。

复用未修改的397 inventory-basis-preflight.py，传原393来源、397原快照及原source hash，重放结果与397原始私有计划整个JSON相同。三份计划仍DRAFT_BLOCKED_NO_WRITE，formal_confirmation/submission_authorized均false、交易为空、临床单位/version为空；未重造产品清单、商品码、包装或转换值。输入hash有效仅证明原件完整，不证明权限或全历史完整。

当前七类观察分别证明管理员配置样本、所选运行源/版本、三Item读取谓词、通用权限布尔、已知Item查询正控制、预留结构、SRE声明类型引用。它们不能自动满足400五条原要求。输出五项NOT_SATISFIED及各自已有观察定位：

| 原合同要求                                         | 当前仍缺什么                                                                    |
| -------------------------------------------------- | ------------------------------------------------------------------------------- |
| 当前有效角色、自动/profile角色及cache              | 同原Inventory身份的实际运行态完整角色与缓存状态证据，非显式User角色行           |
| 有效DocPerm/owner、User Permission、共享及查询过滤 | 对目标商品/公司/货位和目标DocType范围的完整有效权限链，非通用true或三Item正样本 |
| 启用Permission Query脚本及适用性                   | 当前执行视角的脚本及适用性/hash，非一次管理员可见0或原Inventory403              |
| 合并app hooks/overrides和权限脚本cache             | 当前合并值、缓存状态及source/runtime关系，非所选静态字面声明                    |
| 可复现无业务变化快照/版本一致性方法                | 实际后续全历史/订单读取可复现的一致性方法，非两次最小字段相同                   |

这些条目逐项引用400原合同文本和索引，没有增加新的临床/权限政策。当前核验器没有自动接受未来完整性证据或授权历史读取/库存写入的分支。将PASS、schema存在、自报COMPLETE、atomic或migration授权塞进这些固定观察会拒绝；未知包、原件hash漂移、重复JSON键、scope/单位漂移及DRAFT升级同样拒绝。未来真正完整的运行态证据须另经受控独立review，不通过修改当前输入标签升级。

## 安全接续

独立review整个408source、五条原合同绑定、9包输入和三397原计划重放。软件签收后仍保留真实历史读取阻断。下一步沿已有授权经营管理身份，取得上述五项当前运行态证据与一致性方法；已有原生只读路径若不能提供，先明确可用的受支持导出/诊断入口与其具体授权，不擅自直连DB/Redis、导入框架、清cache、赋权或停业务。不能再用结构存在、空列表或局部PASS替代完整性证明。

模块没有HTTP/SSH或写客户端，当前新HTTP/SSH为0，不重新读取401–407原生接口、历史空列表或脚本403。私有包继续留在原目录；公共输出仅需求文字、已接受工单ID、计数与hash，不返回商品/用户/tenant/clinic实际值。实际批次、数量金额、备份、审计事务、回退、具体写权及临床/Release门禁继续保留。

## 验证与保护

6个顶层unittest包含27个语义对抗子例，另测hash篡改、重复JSON键、超界输入、局部PASS不能放行及输出不含私有ID。实际原件离线重放与合成测试分开；strict6/self/raw/治理25需求及累计scope见verification。初始化路径替换曾误指向旧406证据，在隔离工作副本造成两文件未提交改动；已从固定base逐字节恢复，当前旧目录与base无差异，共享旧证据和冻结Git/tag未改，不修改任何旧验收记录。

0业务/UI/API/schema/迁移/依赖/控制代码变化，ERP经营/Medplum临床/Knowledge及权限/审计/医生确认不变，UI7/server和旧原件保持。未PG/FHIR/临床E2E/build/remoteCI/push/merge/deploy/自身独立终验；本项仅离线证据软件与治理交付，GO_LIVE_WITHHELD。
