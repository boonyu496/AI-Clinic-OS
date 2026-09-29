export type TodayTaskBoardAuditAction =
  "TODAY_BOARD_READ" | "BILLING_DAILY_SUMMARY_READ";

export type TodayTaskBoardAuditOutcome = "ATTEMPTED" | "SUCCEEDED" | "FAILED";

export interface TodayTaskBoardAuditInput {
  tenantId: string;
  clinicId: string;
  actorId: string;
  actorRole: string;
  correlationId: string;
  action: TodayTaskBoardAuditAction;
  outcome: TodayTaskBoardAuditOutcome;
  businessDate?: string;
  operationId?: string;
  failureCode?: string;
}

export interface TodayTaskBoardAuditRepository {
  append(input: TodayTaskBoardAuditInput): Promise<void>;
}
