# ACI-0260 部署授权引用

- 授权记录：`.agents/work-items/human-gates/ACI-0260-owner-clinical-synthetic-deploy-authorization.json`
- 授权主体：`project_owner@ai-clinic-os`
- 范围：临床合成测试主机 `82.156.85.60`，exact SHA `61331142`，仅重建 Integration。
- 禁止：生产启用、真实患者、收费/发药/库存 POST、DNS、公网 80/443、Nginx 改写、push。
