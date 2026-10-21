import { useEffect, useRef, useState } from "react";
import { Button } from "@ai-clinic/ui";
import {
  FONT_SCALE_OPTIONS,
  readGuestFontScale,
} from "../display/font-scale-preference";
import {
  getDoctorWorkspace,
  type EncounterSummary,
  type PatientCandidate,
  type TodayTaskBoardItem,
} from "../api/clinic-api";
import { type TodayBoardViewState } from "../AppTodayBoardPanel";
import {
  formatInventoryReminderItem,
  useInventoryReminders,
} from "../AppInventoryRemindersPanel";
import { errorMessage } from "./ui-helpers";
import { workspaceGreeting } from "./workspace-model";
import { KnowledgeSourcesPanel } from "./KnowledgeSourcesPanel";
import { InstructionOriginMappingPanel } from "./InstructionOriginMappingPanel";
import { PlatformProductInstructionAdoptionPanel } from "./PlatformProductInstructionAdoptionPanel";
import {
  toVisitPatient,
  useTodayBoardVisitHeaders,
  visitHeaderLabel,
  visitHeaderForTask,
} from "./today-board-visit-headers";

const stageCopy = {
  waitingIntake: "待接诊/未完接诊",
  noteUnsigned: "待确认病历",
  rxUnsigned: "待签方",
  chargePending: "待收费",
  dispensePending: "待发药",
  followUp: "待随访",
  exceptions: "异常",
} as const;

const bucketOrder: BoardBucket[] = [
  "exceptions",
  "noteUnsigned",
  "rxUnsigned",
  "waitingIntake",
  "chargePending",
  "dispensePending",
  "followUp",
];

type BoardBucket = keyof typeof stageCopy;

function countOf(
  state: TodayBoardViewState,
  key: BoardBucket,
): number | undefined {
  if (state.status !== "ready") return undefined;
  return state.board.counts[key];
}

function formatCount(
  state: TodayBoardViewState,
  key: BoardBucket,
  unit: string,
): string {
  if (state.status === "loading") return "读取中";
  if (state.status === "unconfigured") return "未配置";
  if (state.status === "error") return "暂无";
  return `${state.board.counts[key]} ${unit}`;
}

function uniquePatientCount(state: TodayBoardViewState): number | undefined {
  if (state.status !== "ready") return undefined;
  const ids = new Set<string>();
  for (const items of Object.values(state.board.buckets)) {
    for (const item of items) {
      if (item.patientId !== "system" && item.encounterId !== "system") {
        ids.add(item.patientId);
      }
    }
  }
  return ids.size;
}

function tableRows(state: TodayBoardViewState): Array<{
  item: TodayTaskBoardItem;
  bucket: BoardBucket;
  stage: string;
  action: string;
  risk: { label: string; tone: "success" | "warning" | "danger" | "info" };
}> {
  if (state.status !== "ready") return [];
  const rows: Array<{
    item: TodayTaskBoardItem;
    bucket: BoardBucket;
    stage: string;
    action: string;
    risk: { label: string; tone: "success" | "warning" | "danger" | "info" };
  }> = [];
  for (const bucket of bucketOrder) {
    for (const item of state.board.buckets[bucket]) {
      rows.push({
        item,
        bucket,
        stage: stageCopy[bucket],
        action:
          item.exceptionCode === "RECONCILIATION_FAILED"
            ? "核对对账 →"
            : "继续接诊 →",
        risk:
          bucket === "exceptions"
            ? {
                label: item.exceptionCode
                  ? {
                      PRINT_FAILED: "打印失败",
                      INVENTORY_EXCEPTION: "库存异常",
                      RECONCILIATION_FAILED: "对账失败",
                    }[item.exceptionCode]
                  : "需人工处理",
                tone: "danger",
              }
            : bucket === "waitingIntake"
              ? { label: "请核对当前接诊阶段", tone: "warning" }
              : bucket === "noteUnsigned" || bucket === "rxUnsigned"
                ? { label: "需医生签署", tone: "warning" }
                : bucket === "followUp"
                  ? { label: "审计记录完整", tone: "info" }
                  : { label: "无阻断风险", tone: "success" },
      });
    }
  }
  return rows;
}

function formatUpdatedAt(value: string): string {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}

function kpiValueClass(state: TodayBoardViewState): string {
  return state.status === "error" || state.status === "unconfigured"
    ? "kpi-card__value kpi-card__value--muted"
    : "kpi-card__value";
}

export function DoctorTodayHome({
  todayBoard,
  onOpenQuickVisit,
  onResumeVisit,
  operatorLabel,
  inProgressVisit,
}: {
  todayBoard: TodayBoardViewState;
  onOpenQuickVisit: () => void;
  onResumeVisit: (
    patient: PatientCandidate,
    encounter: EncounterSummary,
  ) => void;
  operatorLabel?: string;
  inProgressVisit?: {
    patient: PatientCandidate;
    encounter: EncounterSummary;
  };
}) {
  const inventory = useInventoryReminders();
  const waiting = countOf(todayBoard, "waitingIntake") ?? 0;
  const notes = countOf(todayBoard, "noteUnsigned") ?? 0;
  const exceptions = countOf(todayBoard, "exceptions") ?? 0;
  const patients = uniquePatientCount(todayBoard);
  const [selectedBucket, setSelectedBucket] = useState<BoardBucket | "all">(
    "all",
  );
  const allRows = tableRows(todayBoard);
  const rows = (
    selectedBucket === "all"
      ? allRows
      : allRows.filter((row) => row.bucket === selectedBucket)
  ).sort(
    (left, right) =>
      Number(right.item.encounterId === inProgressVisit?.encounter.id) -
      Number(left.item.encounterId === inProgressVisit?.encounter.id),
  );
  const taskCountsByEncounter = new Map<string, number>();
  for (const row of allRows) {
    taskCountsByEncounter.set(
      row.item.encounterId,
      (taskCountsByEncounter.get(row.item.encounterId) ?? 0) + 1,
    );
  }
  const encounterIds = [
    ...new Set(
      allRows
        .filter((row) => row.item.encounterId !== "system")
        .map((row) => row.item.encounterId),
    ),
  ];
  const { headers: visitHeaders, retryUnavailable } =
    useTodayBoardVisitHeaders(encounterIds);
  const unavailableNames = Object.values(visitHeaders).filter(
    (header) => header.status === "unavailable",
  ).length;
  const [resumeError, setResumeError] = useState<string>();
  const [resumingId, setResumingId] = useState<string>();
  const resumeVersion = useRef(0);
  const targetKey = allRows
    .map(({ item }) => `${item.encounterId}:${item.patientId}`)
    .join("|");
  useEffect(() => {
    return () => {
      resumeVersion.current += 1;
    };
  }, [targetKey]);
  const fontScale = FONT_SCALE_OPTIONS.find(
    (option) => option.id === readGuestFontScale(),
  );
  const boardMessage =
    todayBoard.status === "loading"
      ? "正在读取今日任务板…"
      : todayBoard.status === "error"
        ? "今日任务板暂不可用"
        : todayBoard.status === "unconfigured"
          ? "今天还没有接诊记录"
          : allRows.length === 0
            ? "今天还没有接诊记录"
            : undefined;

  async function resumeItem(item: TodayTaskBoardItem) {
    const version = ++resumeVersion.current;
    if (
      item.encounterId === "system" ||
      item.exceptionCode === "RECONCILIATION_FAILED"
    ) {
      setResumeError(
        "该待办为系统级日结对账异常，请在打烊日结面板核对收费明细与钱箱流水。",
      );
      return;
    }

    const cached = visitHeaderForTask(visitHeaders[item.encounterId], item);
    if (cached?.status === "ready") {
      setResumeError(undefined);
      onResumeVisit(toVisitPatient(cached.patient), cached.encounter);
      return;
    }

    setResumingId(item.id);
    setResumeError(undefined);
    try {
      const workspace = await getDoctorWorkspace(item.encounterId);
      if (version !== resumeVersion.current) return;
      if (
        !workspace?.patient?.id ||
        workspace.currentEncounter?.id !== item.encounterId ||
        workspace.currentEncounter.patientId !== workspace.patient.id ||
        workspace.patient.id !== item.patientId
      ) {
        setResumeError("无法打开这条就诊。接诊工作台暂不可用。");
        return;
      }
      onResumeVisit(
        toVisitPatient(workspace.patient),
        workspace.currentEncounter,
      );
    } catch (requestError) {
      if (version === resumeVersion.current)
        setResumeError(errorMessage(requestError));
    } finally {
      if (version === resumeVersion.current) setResumingId(undefined);
    }
  }

  const primaryRow =
    allRows.find(
      (row) => row.item.encounterId === inProgressVisit?.encounter.id,
    ) ?? allRows.find((row) => row.item.encounterId !== "system");
  const primaryName = inProgressVisit
    ? inProgressVisit.patient.displayName
    : primaryRow
      ? visitHeaderLabel(
          visitHeaderForTask(
            visitHeaders[primaryRow.item.encounterId],
            primaryRow.item,
          ),
        )
      : undefined;

  return (
    <section className="doctor-home" aria-label="今日接诊">
      <div className="home-hero">
        <div>
          <h1>{workspaceGreeting("DOCTOR", operatorLabel)}</h1>
          <p>
            {todayBoard.status === "ready" && (patients ?? 0) > 0
              ? `今天还有 ${String(patients)} 位患者待处理，优先完成身份确认与过敏史补录。`
              : "今天可以从直接接诊开始。优先完成身份确认与过敏史补录。"}
          </p>
        </div>
        <div className="home-hero__actions">
          <button
            aria-label="＋ 直接接诊"
            className="direct-visit-cta"
            onClick={onOpenQuickVisit}
            type="button"
          >
            <strong>＋ 直接接诊</strong>
            <small>无需预约 · 快速创建本次就诊</small>
          </button>
          {inProgressVisit || primaryRow ? (
            <button
              aria-label={`继续接诊 ${primaryName}${primaryRow ? ` · ${primaryRow.stage}` : ""}`}
              className="start-visit-cta"
              disabled={Boolean(resumingId)}
              onClick={() => {
                if (inProgressVisit) {
                  onResumeVisit(
                    inProgressVisit.patient,
                    inProgressVisit.encounter,
                  );
                } else if (primaryRow) {
                  void resumeItem(primaryRow.item);
                }
              }}
              type="button"
            >
              <strong>继续接诊</strong>
              <small>
                {primaryName}
                {primaryRow ? ` · ${primaryRow.stage}` : ""}
              </small>
            </button>
          ) : null}
        </div>
      </div>
      {inProgressVisit ? (
        <p className="home-in-progress" role="status">
          有进行中就诊：{inProgressVisit.patient.displayName}
          。可从上方继续接诊，或新开直接接诊。返回看板不会结束当前就诊。
        </p>
      ) : null}

      <section className="kpi-grid" aria-label="今日概览">
        <article className="kpi-card">
          <span>待处理患者</span>
          <div>
            <strong className={kpiValueClass(todayBoard)}>
              {todayBoard.status === "ready"
                ? `${String(patients ?? 0)} 人`
                : formatCount(todayBoard, "waitingIntake", "人")}
            </strong>
            {todayBoard.status === "ready" ? (
              <em className="kpi-chip kpi-chip--success">
                {waiting > 0 ? "请核对当前接诊阶段" : "暂无待处理"}
              </em>
            ) : todayBoard.status === "error" ? (
              <em className="kpi-chip kpi-chip--warning">暂不可用</em>
            ) : null}
          </div>
        </article>
        <article className="kpi-card">
          <span>待确认病历</span>
          <div>
            <strong className={kpiValueClass(todayBoard)}>
              {formatCount(todayBoard, "noteUnsigned", "份")}
            </strong>
            {todayBoard.status === "ready" ? (
              <em className="kpi-chip kpi-chip--warning">需医生签署</em>
            ) : todayBoard.status === "error" ? (
              <em className="kpi-chip kpi-chip--warning">暂不可用</em>
            ) : null}
          </div>
        </article>
        <article className="kpi-card">
          <span>待处理接诊</span>
          <div>
            <strong className={kpiValueClass(todayBoard)}>
              {formatCount(todayBoard, "waitingIntake", "人")}
            </strong>
            {todayBoard.status === "ready" ? (
              <em className="kpi-chip kpi-chip--info">待人工确认</em>
            ) : todayBoard.status === "error" ? (
              <em className="kpi-chip kpi-chip--warning">暂不可用</em>
            ) : null}
          </div>
        </article>
        <article className="kpi-card">
          <span>阻断风险</span>
          <div>
            <strong className={kpiValueClass(todayBoard)}>
              {formatCount(todayBoard, "exceptions", "项")}
            </strong>
            {todayBoard.status === "ready" ? (
              <em className="kpi-chip kpi-chip--danger">需停下来核对</em>
            ) : todayBoard.status === "error" ? (
              <em className="kpi-chip kpi-chip--warning">暂不可用</em>
            ) : null}
          </div>
        </article>
        <article className="kpi-card">
          <span>日结对账</span>
          <div>
            <strong className={kpiValueClass(todayBoard)}>
              {todayBoard.status === "ready" &&
              todayBoard.board.reconciliationHealth
                ? todayBoard.board.reconciliationHealth.status === "UNAVAILABLE"
                  ? "不可核验"
                  : todayBoard.board.reconciliationHealth.isBalanced
                    ? "账目平衡"
                    : typeof todayBoard.board.reconciliationHealth
                          .varianceMinor === "number"
                      ? `差额 ${(
                          todayBoard.board.reconciliationHealth.varianceMinor /
                          100
                        ).toFixed(0)}元`
                      : "对账异常"
                : "待打烊"}
            </strong>
            {todayBoard.status === "ready" &&
            todayBoard.board.reconciliationHealth ? (
              <em
                className={`kpi-chip ${
                  todayBoard.board.reconciliationHealth.status === "UNAVAILABLE"
                    ? "kpi-chip--warning"
                    : todayBoard.board.reconciliationHealth.isBalanced
                      ? "kpi-chip--success"
                      : "kpi-chip--danger"
                }`}
              >
                {todayBoard.board.reconciliationHealth.status === "UNAVAILABLE"
                  ? "未接入/不可核验"
                  : todayBoard.board.reconciliationHealth.isBalanced
                    ? "借贷平衡"
                    : "对账异常"}
              </em>
            ) : todayBoard.status === "error" ? (
              <em className="kpi-chip kpi-chip--warning">暂不可用</em>
            ) : (
              <em className="kpi-chip kpi-chip--info">打烊核验</em>
            )}
          </div>
        </article>
      </section>

      {resumeError ? (
        <p className="home-resume-error" role="alert">
          {resumeError}
        </p>
      ) : null}

      <div className="home-layout">
        <article className="today-board-card">
          <header>
            <h2>今日患者与进行中就诊</h2>
            <label>
              <span>筛选任务</span>
              <select
                aria-label="按任务类型筛选"
                onChange={(event) =>
                  setSelectedBucket(event.target.value as BoardBucket | "all")
                }
                value={selectedBucket}
              >
                <option value="all">全部任务</option>
                {bucketOrder.map((bucket) => (
                  <option key={bucket} value={bucket}>
                    仅看{stageCopy[bucket]}
                  </option>
                ))}
              </select>
            </label>
          </header>
          <div className="today-table-wrap">
            <table className="today-table">
              <thead>
                <tr>
                  <th>患者</th>
                  <th>阶段</th>
                  <th>风险与确认</th>
                  <th>最近更新</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {boardMessage ||
                (todayBoard.status === "ready" && rows.length === 0) ? (
                  <tr>
                    <td className="today-table__empty" colSpan={5}>
                      <strong
                        role={
                          todayBoard.status === "error" ? "alert" : "status"
                        }
                      >
                        {boardMessage ?? "当前筛选条件下没有待处理任务"}
                      </strong>
                      {todayBoard.status === "unconfigured" ||
                      (todayBoard.status === "ready" &&
                        allRows.length === 0) ? (
                        <span>
                          从“直接接诊”搜索并人工确认患者，或完成最小建档。不展示演示患者。
                        </span>
                      ) : null}
                    </td>
                  </tr>
                ) : (
                  rows.map((row) => {
                    const patientName =
                      row.item.encounterId === "system"
                        ? "系统日结对账"
                        : visitHeaderLabel(
                            visitHeaderForTask(
                              visitHeaders[row.item.encounterId],
                              row.item,
                            ),
                          );
                    const openedDate = new Date(
                      row.item.openedAt,
                    ).toLocaleDateString("en-CA", {
                      timeZone: "Asia/Shanghai",
                    });
                    const isCarried =
                      todayBoard.status === "ready" &&
                      openedDate < todayBoard.board.businessDate;
                    const stage =
                      row.bucket === "waitingIntake" && isCarried
                        ? "历史未完接诊"
                        : row.stage;
                    return (
                      <tr key={row.item.id}>
                        <td>{patientName}</td>
                        <td>
                          {stage}
                          {(taskCountsByEncounter.get(row.item.encounterId) ??
                            0) > 1 ? (
                            <small>同次就诊</small>
                          ) : null}
                        </td>
                        <td>
                          <em className={`kpi-chip kpi-chip--${row.risk.tone}`}>
                            {row.risk.label}
                          </em>
                        </td>
                        <td>{formatUpdatedAt(row.item.openedAt)}</td>
                        <td>
                          <button
                            aria-label={
                              row.item.exceptionCode === "RECONCILIATION_FAILED"
                                ? "核对日结对账单"
                                : `继续接诊 ${patientName} · ${stage}`
                            }
                            className="table-link"
                            disabled={resumingId === row.item.id}
                            onClick={() => void resumeItem(row.item)}
                            type="button"
                          >
                            {row.action}
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          {unavailableNames > 0 && (
            <p role="status">
              {unavailableNames} 条就诊的姓名暂不可用，可继续按原就诊打开。
              <Button onClick={retryUnavailable} variant="secondary">
                重新读取姓名
              </Button>
            </p>
          )}
          <p className="clinical-note">
            <span aria-hidden="true">ⓘ</span>
            <span>
              患者身份和过敏史必须由工作人员确认；系统不会依据姓名或手机号自动合并患者。
              <small>直接接诊可创建本次就诊，不依赖预约。</small>
            </span>
          </p>
        </article>

        <aside className="home-aside">
          <KnowledgeSourcesPanel />
          <PlatformProductInstructionAdoptionPanel />
          <InstructionOriginMappingPanel />
          <article className="ai-summary-card">
            <h2>✦ AI 交班摘要 · 仅供参考</h2>
            <p>
              {todayBoard.status === "ready"
                ? `${String(notes)} 份病历草稿待确认；${String(exceptions)} 项阻断风险；${String(waiting)} 条待处理接诊（可能包含历史未完接诊）。`
                : "当前没有可安全聚合的交班摘要。AI 不能代替医生确认。"}
            </p>
            <div className="ai-summary-card__evidence">
              <strong>工作视图，不是病历事实源</strong>
              <span>签署与发药仍走正式路径。AI 不能代替医生确认。</span>
            </div>
            {primaryRow ? (
              <button
                className="table-link"
                disabled={Boolean(resumingId)}
                onClick={() => void resumeItem(primaryRow.item)}
                type="button"
              >
                查看接诊任务 →
              </button>
            ) : null}
          </article>

          <article className="home-reminders">
            <h2>今日提醒</h2>
            {todayBoard.status === "ready" && notes > 0 ? (
              <p className="home-reminder home-reminder--danger">
                <span aria-hidden="true">1</span>
                完成 {String(notes)} 份待确认病历
              </p>
            ) : (
              <p className="home-reminder home-reminder--success">
                <span aria-hidden="true">✓</span>
                暂无待确认病历
              </p>
            )}
            {todayBoard.status === "ready" && exceptions > 0 ? (
              <p className="home-reminder home-reminder--warning">
                <span aria-hidden="true">2</span>
                核对 {String(exceptions)} 项阻断风险
              </p>
            ) : (
              <p className="home-reminder home-reminder--success">
                <span aria-hidden="true">✓</span>
                暂无阻断风险项
              </p>
            )}
            {inventory.status === "ready" &&
            inventory.board.reminders.length > 0 ? (
              inventory.board.reminders.map((item) => (
                <p
                  className="home-reminder home-reminder--warning"
                  key={`${item.erpItemCode}:${item.batchId}`}
                >
                  <span aria-hidden="true">!</span>
                  {formatInventoryReminderItem(item)}
                </p>
              ))
            ) : inventory.status === "ready" ? (
              <p className="home-reminder home-reminder--success">
                <span aria-hidden="true">✓</span>
                暂无库存效期阻断
              </p>
            ) : inventory.status === "error" ? (
              <p className="home-reminder home-reminder--warning" role="status">
                <span aria-hidden="true">!</span>
                库存效期提醒暂不可用
              </p>
            ) : inventory.status === "unconfigured" ? (
              <p className="home-reminder home-reminder--success">
                <span aria-hidden="true">✓</span>
                库存效期提醒未配置
              </p>
            ) : (
              <p className="home-reminder home-reminder--success">
                <span aria-hidden="true">·</span>
                正在核对库存效期…
              </p>
            )}
            <p className="home-reminders__footnote">
              库存效期提醒是经营只读信息，不是发药、处方或安全检查。
            </p>
          </article>

          <article className="home-degraded-note">
            <h2>AI 或知识服务不可用？</h2>
            <p>
              不影响手工书写、处方确认、收费和发药。系统将明确显示服务降级状态。
            </p>
          </article>

          <p className="home-font-hint">
            当前字号：{fontScale?.label ?? "标准"}
            <span>可随时切换为大号，布局保持可读。</span>
          </p>
        </aside>
      </div>
    </section>
  );
}
