# ACI-0361 受控本地浏览器走查

实际PC/H5组件、实际Integration路由与PostgresSqlDatabase事务；仅localhost5181/3611，独立随机aci0361_browser_* schema。FHIR、告知、存储、ASR/LLM明确SYNTHETIC_TEST_ONLY。采音是浏览器生成的振荡器媒体流，并用实际MediaRecorder/WAV转换；没有硬件麦克风或真实患者/Provider。

使用C:/Temp/aci0361-pg.json的独立WSL测试集群。Windows测试进程仅预加载C:/Temp/aci0361-pg-stream.cjs，将pg真实线协议流转至该集群Unix socket；不伪造SQL响应，不进入发布镜像。NODE_OPTIONS仅对该本地进程设置。

启动：corepack pnpm --filter @ai-clinic/integration exec tsx ../../output/playwright/aci0361/server.ts。结束后只清自身随机schema，PG测试集群数据不删除，记录启动/停止路径供独立复核。
