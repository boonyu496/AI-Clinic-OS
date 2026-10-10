# ACI-0360 本地受控合成浏览器走查

仅通过临时入口加载实际 DoctorWorkspacePanel / ClinicalScribeCapturePage；生产 Vite 构建无此入口。仅监听 loopback。
真实 Integration 路由、PostgresSqlDatabase 事务、录音协调/分片、ASR后处理编排、草稿保存与来源持久化。
FHIR身份/工作台、告知材料、音频存储、ASR/LLM均为明确 SYNTHETIC_TEST_ONLY；浏览器使用合成媒体设备。非实体手机、真实患者或 Provider 验收。
运行：corepack pnpm --filter @ai-clinic/integration exec tsx ../../output/playwright/aci0360/server.ts。
只创建自身随机 aci0360_browser_* schema；终止只清理自身 schema，未接触共享业务数据库。
