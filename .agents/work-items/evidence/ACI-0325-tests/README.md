# ACI-0325 受控软件证据

codex@host，2026-10-08T10:38:02.417Z。真实React诊断组件/typed client与本地mock HTTP，合成enc-a/enc-b；不是Medplum集成、真实患者或生产验收。

复跑：将fixture-server.mjs/main.tsx/index.html分别复制为C:/Temp/aci0325-browser/server.mjs/main.tsx/index.html；main.tsx的/@fs源码路径改为独立复核exact工作树；运行node server.mjs "独立工作树绝对路径"。安装的Playwright CLI脚本路径通过ACI0325_PLAYWRIGHT_CLI提供，再运行browser-repro.mjs。CLI按snapshot定位、独立dialog-accept完成医师弹窗；延迟15秒，切就诊后等待16秒。

首轮脚本run-code传入语句而非回调导致SyntaxError: Unexpected identifier 'page'，未完成等待，日志仅初始部分，保留为incomplete；改为async(page)回调后完整PASS。旧会话浏览器停在弹窗的输出不能算PASS。

backend-red为原实际路径9失败、frontend-red为2失败；其余skipped仅test-name过滤，不是绿测跳过。新增完整前端30、后端102、固定安全/目录/接受包含46均0skip。继承绿测72/163是上一会话记录，不重算为本轮实测。当前浏览器首个503是受控注入，最终console返回Errors=0；不是生产零错误证明。
