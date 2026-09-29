import { z } from "zod";

export const todayTaskBoardContractVersion = "aci0183-today-board-v2" as const;
export const todayTaskBoardClinicTimezone = "Asia/Shanghai" as const;

export const todayTaskKinds = [
  "WAITING_INTAKE",
  "NOTE_UNSIGNED",
  "RX_UNSIGNED",
  "CHARGE_PENDING",
  "DISPENSE_PENDING",
  "FOLLOW_UP",
  "EXCEPTION",
] as const;

export type TodayTaskKind = (typeof todayTaskKinds)[number];

export const todayTaskCarryForwardKinds = [
  "WAITING_INTAKE",
  "NOTE_UNSIGNED",
  "RX_UNSIGNED",
  "CHARGE_PENDING",
  "DISPENSE_PENDING",
] as const satisfies readonly TodayTaskKind[];

export const todayTaskExceptionCodes = [
  "PRINT_FAILED",
  "INVENTORY_EXCEPTION",
  "RECONCILIATION_FAILED",
] as const;

export type TodayTaskExceptionCode = (typeof todayTaskExceptionCodes)[number];

export const todayTaskSourceKinds = [
  "ENCOUNTER",
  "NOTE",
  "PRESCRIPTION",
  "CHARGE",
  "DISPENSE",
  "STOCK_POSTING",
  "PRINT",
  "INVENTORY",
  "FOLLOW_UP_TASK",
] as const;

export type TodayTaskSourceKind = (typeof todayTaskSourceKinds)[number];

export const todayTaskStatuses = ["OPEN", "CLOSED"] as const;

export type TodayTaskStatus = (typeof todayTaskStatuses)[number];

const scopedId = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/);

const expectedSourceKind: Record<
  TodayTaskKind,
  readonly TodayTaskSourceKind[]
> = {
  WAITING_INTAKE: ["ENCOUNTER"],
  NOTE_UNSIGNED: ["NOTE"],
  RX_UNSIGNED: ["PRESCRIPTION"],
  CHARGE_PENDING: ["CHARGE"],
  DISPENSE_PENDING: ["DISPENSE"],
  FOLLOW_UP: ["FOLLOW_UP_TASK"],
  EXCEPTION: ["PRINT", "INVENTORY", "STOCK_POSTING", "CHARGE"],
};

export const todayTaskBoardCopy = {
  notSecondSourceOfTruth:
    "今日任务板是工作视图，不是病历、收费或库存的权威记录。",
  unconfigured: "今日任务板尚未配置。",
  aiCannotRead: "AI 不能读取今日任务板。",
  accessForbidden: "无权访问当前诊所的今日任务板。",
  auditFailed: "今日任务板审计写入失败，系统不会返回待办。",
  empty: "今日暂无待处理事项。",
  waitingIntake: "待接诊",
  noteUnsigned: "待签病历",
  rxUnsigned: "待签方",
  chargePending: "待收费",
  dispensePending: "待发药",
  followUp: "待随访",
  exceptions: "异常",
  printFailed: "打印失败",
  inventoryException: "库存异常",
  reconciliationFailed: "对账失败",
} as const;

export class TodayTaskBoardRuleError extends Error {
  readonly httpStatus = 409;
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "TodayTaskBoardRuleError";
  }
}

export const todayTaskProjectionInputSchema = z
  .object({
    id: scopedId.optional(),
    tenantId: scopedId,
    clinicId: scopedId,
    businessDate: z.string().date(),
    kind: z.enum(todayTaskKinds),
    exceptionCode: z.enum(todayTaskExceptionCodes).optional(),
    sourceKind: z.enum(todayTaskSourceKinds),
    sourceId: scopedId,
    encounterId: scopedId,
    patientId: scopedId,
    status: z.enum(todayTaskStatuses).default("OPEN"),
    openedAt: z.string().datetime(),
    closedAt: z.string().datetime().optional(),
  })
  .strict();

export type TodayTaskProjectionInput = z.input<
  typeof todayTaskProjectionInputSchema
>;

export interface TodayTaskRef {
  id: string;
  tenantId: string;
  clinicId: string;
  businessDate: string;
  kind: TodayTaskKind;
  exceptionCode?: TodayTaskExceptionCode;
  sourceKind: TodayTaskSourceKind;
  sourceId: string;
  encounterId: string;
  patientId: string;
  status: TodayTaskStatus;
  openedAt: string;
  closedAt?: string;
}

export const todayTaskBoardQuerySchema = z.object({
  date: z.string().date().optional(),
});

export type TodayTaskBoardQuery = {
  businessDate?: string;
  includeFinancialReconciliation?: boolean;
};

export interface TodayTaskBoardItem {
  id: string;
  kind: TodayTaskKind;
  exceptionCode?: TodayTaskExceptionCode;
  sourceKind: TodayTaskSourceKind;
  sourceId: string;
  encounterId: string;
  patientId: string;
  openedAt: string;
}

export interface TodayTaskBoardCounts {
  waitingIntake: number;
  noteUnsigned: number;
  rxUnsigned: number;
  chargePending: number;
  dispensePending: number;
  followUp: number;
  exceptions: number;
}

export type TodayBoardReconciliationStatus =
  "BALANCED" | "IMBALANCED" | "UNAVAILABLE";

export interface TodayBoardReconciliationHealth {
  businessDate: string;
  isBalanced: boolean;
  status: TodayBoardReconciliationStatus;
  varianceMinor?: number;
  postedChargeCount?: number;
  netCashDrawerMinor?: number;
  unresolvedExceptionCount: number;
}

export function evaluateReconciliationHealth(input: {
  businessDate: string;
  varianceMinor: number;
  postedChargeCount: number;
  netCashDrawerMinor: number;
  unresolvedExceptionCount?: number;
}): TodayBoardReconciliationHealth {
  const isBalanced = input.varianceMinor === 0;
  return {
    businessDate: input.businessDate,
    status: isBalanced ? "BALANCED" : "IMBALANCED",
    isBalanced,
    varianceMinor: input.varianceMinor,
    postedChargeCount: input.postedChargeCount,
    netCashDrawerMinor: input.netCashDrawerMinor,
    unresolvedExceptionCount: input.unresolvedExceptionCount ?? 0,
  };
}

export function evaluateUnavailableReconciliationHealth(input: {
  businessDate: string;
  unresolvedExceptionCount?: number;
}): TodayBoardReconciliationHealth {
  return {
    businessDate: input.businessDate,
    status: "UNAVAILABLE",
    isBalanced: false,
    unresolvedExceptionCount: input.unresolvedExceptionCount ?? 0,
  };
}

export function redactReconciliationHealth(
  health: TodayBoardReconciliationHealth,
): TodayBoardReconciliationHealth {
  return {
    businessDate: health.businessDate,
    status: health.status,
    isBalanced: health.isBalanced,
    unresolvedExceptionCount: health.unresolvedExceptionCount,
  };
}

export interface TodayTaskBoard {
  contractVersion: typeof todayTaskBoardContractVersion;
  clinicTimezone: typeof todayTaskBoardClinicTimezone;
  sourceOfTruth: "PROJECTION_NOT_SYSTEM_OF_RECORD";
  businessDate: string;
  counts: TodayTaskBoardCounts;
  buckets: {
    waitingIntake: TodayTaskBoardItem[];
    noteUnsigned: TodayTaskBoardItem[];
    rxUnsigned: TodayTaskBoardItem[];
    chargePending: TodayTaskBoardItem[];
    dispensePending: TodayTaskBoardItem[];
    followUp: TodayTaskBoardItem[];
    exceptions: TodayTaskBoardItem[];
  };
  reconciliationHealth?: TodayBoardReconciliationHealth;
}

export function businessDateInClinicTimezone(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: todayTaskBoardClinicTimezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  if (!year || !month || !day) {
    throw new TodayTaskBoardRuleError(
      "TODAY_BOARD_DATE_UNAVAILABLE",
      "无法确定诊所营业日。",
    );
  }
  return `${year}-${month}-${day}`;
}

export function projectTodayTask(
  input: TodayTaskProjectionInput,
): TodayTaskRef {
  const parsed = todayTaskProjectionInputSchema.parse(input);
  if (parsed.kind === "EXCEPTION") {
    if (!parsed.exceptionCode) {
      throw new TodayTaskBoardRuleError(
        "TODAY_BOARD_EXCEPTION_CODE_REQUIRED",
        "异常任务必须带异常码。",
      );
    }
  } else if (parsed.exceptionCode) {
    throw new TodayTaskBoardRuleError(
      "TODAY_BOARD_EXCEPTION_CODE_NOT_ALLOWED",
      "非异常任务不得带异常码。",
    );
  }

  const allowedSources = expectedSourceKind[parsed.kind];
  if (!allowedSources.includes(parsed.sourceKind)) {
    throw new TodayTaskBoardRuleError(
      "TODAY_BOARD_SOURCE_KIND_MISMATCH",
      "任务种类与来源种类不匹配。",
    );
  }

  if (parsed.status === "CLOSED" && !parsed.closedAt) {
    throw new TodayTaskBoardRuleError(
      "TODAY_BOARD_CLOSED_AT_REQUIRED",
      "关闭任务必须记录关闭时间。",
    );
  }

  return {
    id: parsed.id ?? parsed.sourceId,
    tenantId: parsed.tenantId,
    clinicId: parsed.clinicId,
    businessDate: parsed.businessDate,
    kind: parsed.kind,
    ...(parsed.exceptionCode ? { exceptionCode: parsed.exceptionCode } : {}),
    sourceKind: parsed.sourceKind,
    sourceId: parsed.sourceId,
    encounterId: parsed.encounterId,
    patientId: parsed.patientId,
    status: parsed.status,
    openedAt: parsed.openedAt,
    ...(parsed.closedAt ? { closedAt: parsed.closedAt } : {}),
  };
}

function toBoardItem(task: TodayTaskRef): TodayTaskBoardItem {
  return {
    id: task.id,
    kind: task.kind,
    ...(task.exceptionCode ? { exceptionCode: task.exceptionCode } : {}),
    sourceKind: task.sourceKind,
    sourceId: task.sourceId,
    encounterId: task.encounterId,
    patientId: task.patientId,
    openedAt: task.openedAt,
  };
}

function sortItems(items: TodayTaskBoardItem[]): TodayTaskBoardItem[] {
  return [...items].sort((left, right) => {
    const byTime = left.openedAt.localeCompare(right.openedAt);
    return byTime !== 0 ? byTime : left.sourceId.localeCompare(right.sourceId);
  });
}

export function isVisibleOnTodayBoard(
  task: TodayTaskRef,
  scope: {
    tenantId: string;
    clinicId: string;
    businessDate: string;
  },
): boolean {
  if (task.status !== "OPEN") return false;
  if (task.tenantId !== scope.tenantId) return false;
  if (task.clinicId !== scope.clinicId) return false;
  if (task.businessDate > scope.businessDate) return false;
  if (
    (todayTaskCarryForwardKinds as readonly TodayTaskKind[]).includes(task.kind)
  ) {
    return true;
  }
  return task.businessDate === scope.businessDate;
}

export function assembleTodayBoard(input: {
  tenantId: string;
  clinicId: string;
  businessDate: string;
  tasks: readonly TodayTaskRef[];
  reconciliationHealth?:
    | Omit<TodayBoardReconciliationHealth, "unresolvedExceptionCount">
    | undefined;
}): TodayTaskBoard {
  const open = input.tasks.filter((task) =>
    isVisibleOnTodayBoard(task, {
      tenantId: input.tenantId,
      clinicId: input.clinicId,
      businessDate: input.businessDate,
    }),
  );

  const buckets = {
    waitingIntake: sortItems(
      open.filter((task) => task.kind === "WAITING_INTAKE").map(toBoardItem),
    ),
    noteUnsigned: sortItems(
      open.filter((task) => task.kind === "NOTE_UNSIGNED").map(toBoardItem),
    ),
    rxUnsigned: sortItems(
      open.filter((task) => task.kind === "RX_UNSIGNED").map(toBoardItem),
    ),
    chargePending: sortItems(
      open.filter((task) => task.kind === "CHARGE_PENDING").map(toBoardItem),
    ),
    dispensePending: sortItems(
      open.filter((task) => task.kind === "DISPENSE_PENDING").map(toBoardItem),
    ),
    followUp: sortItems(
      open.filter((task) => task.kind === "FOLLOW_UP").map(toBoardItem),
    ),
    exceptions: sortItems(
      open.filter((task) => task.kind === "EXCEPTION").map(toBoardItem),
    ),
  };

  // If reconciliation health is provided and isBalanced is false,
  // ensure an EXCEPTION item with RECONCILIATION_FAILED exists in exceptions bucket
  if (
    input.reconciliationHealth &&
    !input.reconciliationHealth.isBalanced &&
    !buckets.exceptions.some((e) => e.exceptionCode === "RECONCILIATION_FAILED")
  ) {
    buckets.exceptions.push({
      id: `recon-failed-${input.businessDate}`,
      kind: "EXCEPTION",
      exceptionCode: "RECONCILIATION_FAILED",
      sourceKind: "CHARGE",
      sourceId: `recon-${input.businessDate}`,
      encounterId: "system",
      patientId: "system",
      openedAt: `${input.businessDate}T00:00:00.000Z`,
    });
    buckets.exceptions = sortItems(buckets.exceptions);
  }

  const counts: TodayTaskBoardCounts = {
    waitingIntake: buckets.waitingIntake.length,
    noteUnsigned: buckets.noteUnsigned.length,
    rxUnsigned: buckets.rxUnsigned.length,
    chargePending: buckets.chargePending.length,
    dispensePending: buckets.dispensePending.length,
    followUp: buckets.followUp.length,
    exceptions: buckets.exceptions.length,
  };

  const reconciliationHealth: TodayBoardReconciliationHealth | undefined =
    input.reconciliationHealth
      ? {
          ...input.reconciliationHealth,
          unresolvedExceptionCount: counts.exceptions,
        }
      : undefined;

  return {
    contractVersion: todayTaskBoardContractVersion,
    clinicTimezone: todayTaskBoardClinicTimezone,
    sourceOfTruth: "PROJECTION_NOT_SYSTEM_OF_RECORD",
    businessDate: input.businessDate,
    counts,
    buckets,
    ...(reconciliationHealth ? { reconciliationHealth } : {}),
  };
}
