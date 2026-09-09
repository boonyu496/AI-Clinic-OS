import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const AGENTS_DIR = path.resolve(SCRIPT_DIR, "..");
const WORK_ITEMS_DIR = path.join(AGENTS_DIR, "work-items");
const HANDOFFS_DIR = path.join(WORK_ITEMS_DIR, "handoffs");
const TEMPLATE = path.join(AGENTS_DIR, "templates", "TASK-HANDOFF.md");
const INDEX = path.join(HANDOFFS_DIR, "HANDOFF-INDEX.md");
const ALLOWED_STATUSES = new Set([
  "DRAFT",
  "READY_FOR_IMPLEMENTATION",
  "IN_PROGRESS",
  "BLOCKED",
  "IMPLEMENTED_CANDIDATE",
  "AWAITING_VALIDATION",
  "VALIDATED_CANDIDATE",
  "ACCEPTED",
  "AWAITING_REVIEW",
  "READY_FOR_MERGE",
  "DONE",
  "REJECTED",
]);
const REQUIRED_SECTIONS = [
  "## 当前状态",
  "## 已完成事实与证据",
  "## 尚未完成与阻塞",
  "## 验证状态",
  "## 下一位 Agent 的安全下一步",
  "## 更新日志",
];

const errors = [];
if (!fs.existsSync(TEMPLATE))
  errors.push("缺少 Task 交接模板 .agents/templates/TASK-HANDOFF.md");
if (!fs.existsSync(INDEX))
  errors.push("缺少交接索引 .agents/work-items/handoffs/HANDOFF-INDEX.md");
const index = fs.existsSync(INDEX) ? fs.readFileSync(INDEX, "utf8") : "";
const workItems = fs
  .readdirSync(WORK_ITEMS_DIR)
  .filter((name) => /^ACI-\d+\.json$/.test(name))
  .sort();
for (const name of workItems) {
  const id = path.basename(name, ".json");
  const workItem = JSON.parse(
    fs.readFileSync(path.join(WORK_ITEMS_DIR, name), "utf8"),
  );
  const expectedStatus = workItem.status;
  const handoffPath = path.join(HANDOFFS_DIR, `${id}.md`);
  if (!fs.existsSync(handoffPath)) {
    errors.push(
      `${id} 缺少 Task 交接文件 ${path.relative(AGENTS_DIR, handoffPath)}`,
    );
    continue;
  }
  const handoff = fs.readFileSync(handoffPath, "utf8");
  if (!handoff.includes(`Task ID：${id}`))
    errors.push(`${id} 交接文件的 Task ID 不匹配`);
  for (const section of REQUIRED_SECTIONS)
    if (!handoff.includes(section))
      errors.push(`${id} 交接文件缺少章节 ${section}`);
  const statusMatch = handoff.match(/- 状态：([^\r\n]+)/);
  const handoffStatus = statusMatch?.[1]?.trim();
  if (!handoffStatus || !ALLOWED_STATUSES.has(handoffStatus))
    errors.push(`${id} 交接文件状态无效`);
  if (expectedStatus && handoffStatus && expectedStatus !== handoffStatus)
    errors.push(
      `${id} 工单状态 ${expectedStatus} 与交接状态 ${handoffStatus} 不一致`,
    );
  if (!/- 最后更新：.+/.test(handoff))
    errors.push(`${id} 交接文件缺少最后更新时间`);
  if (!index.includes(id)) errors.push(`交接索引缺少 ${id}`);
}
if (errors.length > 0) {
  console.error("HANDOFF_CONTINUITY=FAIL");
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}
console.log("HANDOFF_CONTINUITY=PASS");
console.log(`tasks=${workItems.length}`);
