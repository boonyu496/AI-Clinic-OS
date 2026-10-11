# ACI-0362 测试站前后端发布材料

所有者本轮明确授权：将已复核版本的前端和后端一起更新到测试站。对应候选 `ad377a6c576dd7372c3894008d0fad63ae0c96ce`、tree `3f0ccc0389ea9f36e10f5ac95c15882d91d09975`，源代码复核 `VR-036202 PASS`。这是受控测试站更新，正式临床签收、真实录音模型效果和 PRODUCTION-READY 未由本发布证明。

- 当前测试站：https://clinic.boonai.cn/
- 前端发布目录：`/opt/clinic-os/releases/candidate-ad377a6c-20261011-aci0362`；入口资源 `index-DOAu08mM.js`。
- clean exact 源码后端基镜像：`sha256:0daa3e93896c871bde469e21096ef892c835ba4865e80a60784311fa56643551`。
- 实际运行兼容镜像：`sha256:a77eab587534f29395aed4d8e38518ffd08bf52ce74e69c3f3d24d9186bd863a`。1054 个编译文件逐字节匹配候选构建；兼容层只将 0075 SQL 的 LF 打包为 CRLF，严格匹配旧运行物及数据库登记值，不改 SQL 语义/源码/迁移记录，不跳过启动 migrate 校验。
- 运行迁移74文件与旧运行物逐字节一致；数据库登记75条保持，0068是历史 ledger-only 条目。不能称75个源文件一致。
- 原 clinical.env、base compose、nginx及容器环境指纹保持；5个其他容器 ID/StartedAt保持；只重建 Integration。

发布配置必须使用原 base compose 加新 override，不能省略 override 后误切回旧镜像：

```sh
docker compose --env-file /etc/clinic-os/clinical.env -p clinic-os-production-clinical -f /etc/clinic-os/production/compose.clinical.yml -f /etc/clinic-os/production/compose.aci0362-ad377a6c.override.yml ps integration
```

已保留旧84前端目录、805后端镜像、原base compose/env。安全回滚脚本默认只读核对当前版本/配置、旧静态hash、旧镜像、迁移登记，并确认没有录音/暂停及在途处理；失败即停止。仅所有者需要回滚时使用 `--execute`：

```sh
python3 /opt/clinic-os/releases/candidate-ad377a6c-20261011-aci0362/rollback-guarded.py
# 上一条通过且明确需要回滚时：
python3 /opt/clinic-os/releases/candidate-ad377a6c-20261011-aci0362/rollback-guarded.py --execute
```

默认预检查已实际通过，未执行破坏当前发布的回滚演练。早期 rollback.sh 保留操作历史，后续优先使用 guarded 后继。原失败候选、VR-036201及兼容层第一次构建失败日志保持，不改写历史。

证据链：owner-authorization -> packages -> image-build -> migration-compatibility-image -> release-manifest -> cutover-journal -> verification -> independent-publication-review -> publication-completion。主代理公网10资源+PC/手机入口2+健康2共14检查通过；非实施者独立只读检查另见独立报告。源码冻结及共享工作树保护另见 publication-checks。

现场下一步：电脑强刷新、手机刷新，授权人员自然复验主诉/症状提炼、第二段追加、空结果清晰失败和查看原文/显式重试。没有发起患者正式记录写入、真实 Provider探针或补做现场验收。Integration工作层、Medplum正式临床、ERP经营归属及医师确认/同意/审计/tenant边界保持。GO_LIVE_WITHHELD。
