# ACI-0411 R6 MariaDB 来源观察

- 用途：只读核对候选的原生工具选项、事务一致读与 DDL 限制；未修改或复制上游代码到第一方 runtime。
- 官方文档：[mariadb-dump](https://mariadb.com/docs/server/clients-and-utilities/backup-restore-and-import-clients/mariadb-dump)。
- 源码：MariaDB/server `10.11` 分支，固定 commit `1716bf8fc941cf95aa2c7653bd8fcdfb305f7697`，文件 [client/mysqldump.c](https://github.com/MariaDB/server/blob/1716bf8fc941cf95aa2c7653bd8fcdfb305f7697/client/mysqldump.c)。观察原字节 SHA256 `7cbb348656bda083973f8c6f50bf4061a58defa96ed583792829cfe8797abe62`。
- 文件头声明 GNU GPL version 2。完整观察原字节只留本机私有研究目录，不作为运行代码或内嵌第三方实现提交。
- 观察：默认关闭 master-data/flush-logs/global lock，事务模式设置 REPEATABLE READ 并开始 consistent snapshot；global lock、master-data 或 transaction+flush-logs 可触发 FLUSH 路径，因此候选禁用这些选项。
- 限制：该 branch 固定源不是已装 10.11.18 二进制的可重建 provenance。版本 tag/文件后缀首次查找失败未作为证据；最终固定源以上述 commit/原字节为准。实际账号权限/工具是否走同一路径仍待另批实测，不据此声称“当前必能成功”。
