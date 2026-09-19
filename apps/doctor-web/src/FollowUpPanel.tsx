import { useEffect, useRef, useState } from "react";
import { Button, Card, StatusBadge } from "@ai-clinic/ui";
import {
  cancelFollowUp,
  ClinicApiError,
  completeFollowUp,
  createFollowUp,
  listFollowUps,
  type EncounterSummary,
  type FollowUpSummary,
} from "./api/clinic-api";
import { errorMessage, getStableKey } from "./workspace/ui-helpers";

function clinicToday(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  return ["year", "month", "day"]
    .map((type) => parts.find((part) => part.type === type)?.value)
    .join("-");
}

function toClinicOffsetDateTime(value: string): string {
  return `${value}:00+08:00`;
}

const reasonCopy: Record<FollowUpSummary["reasonCode"], string> = {
  MEDICATION_REVIEW: "用药复核",
  RESULT_REVIEW: "结果复核",
  SYMPTOM_CHECK: "症状回访",
  ROUTINE: "常规随访",
};

const statusCopy = {
  requested: { label: "待随访", tone: "warning" as const },
  completed: { label: "已完成", tone: "success" as const },
  cancelled: { label: "已取消", tone: "neutral" as const },
};

export function FollowUpPanel({
  encounter,
}: {
  encounter?: EncounterSummary | undefined;
}) {
  const [date, setDate] = useState(clinicToday);
  const [dueAt, setDueAt] = useState("");
  const [reasonCode, setReasonCode] =
    useState<FollowUpSummary["reasonCode"]>("ROUTINE");
  const [items, setItems] = useState<FollowUpSummary[]>([]);
  const [status, setStatus] = useState<
    "loading" | "ready" | "disabled" | "error"
  >("loading");
  const [message, setMessage] = useState("");
  const [workingId, setWorkingId] = useState<string>();
  const [cancellationCodes, setCancellationCodes] = useState<
    Record<string, NonNullable<FollowUpSummary["cancellationCode"]> | "">
  >({});
  const keys = useRef(new Map<string, string>());

  async function refresh(targetDate = date) {
    const result = await listFollowUps(targetDate);
    setItems(result);
    setStatus("ready");
    setMessage("");
  }

  useEffect(() => {
    let active = true;
    setStatus("loading");
    void listFollowUps(date)
      .then((result) => {
        if (!active) return;
        setItems(result);
        setStatus("ready");
        setMessage("");
      })
      .catch((requestError: unknown) => {
        if (!active) return;
        if (
          requestError instanceof ClinicApiError &&
          requestError.code === "FOLLOW_UP_MODULE_DISABLED"
        ) {
          setStatus("disabled");
          setMessage("当前诊所未启用随访模块；既有手工流程不受影响。");
        } else {
          setStatus("error");
          setMessage(errorMessage(requestError));
        }
      });
    return () => {
      active = false;
    };
  }, [date]);

  async function create() {
    if (!encounter || !dueAt) return;
    setWorkingId("create");
    try {
      await createFollowUp(
        {
          patientId: encounter.patientId,
          encounterId: encounter.id,
          dueAt: toClinicOffsetDateTime(dueAt),
          reasonCode,
        },
        getStableKey(
          keys.current,
          `create:${encounter.id}:${dueAt}:${reasonCode}`,
          `follow-up:${encounter.id}:${dueAt}:${reasonCode}`,
        ),
      );
      const dueDate = dueAt.slice(0, 10);
      setDueAt("");
      if (dueDate === date) {
        await refresh(dueDate);
      } else {
        setDate(dueDate);
      }
    } catch (requestError) {
      setStatus("error");
      setMessage(errorMessage(requestError));
    } finally {
      setWorkingId(undefined);
    }
  }

  async function complete(item: FollowUpSummary) {
    setWorkingId(item.id);
    try {
      await completeFollowUp(
        item.id,
        item.version,
        getStableKey(
          keys.current,
          `complete:${item.id}:${item.version}`,
          `follow-up-complete:${item.id}:${item.version}`,
        ),
      );
      await refresh();
    } catch (requestError) {
      setStatus("error");
      setMessage(errorMessage(requestError));
    } finally {
      setWorkingId(undefined);
    }
  }

  async function cancel(item: FollowUpSummary) {
    const code = cancellationCodes[item.id];
    if (!code) return;
    setWorkingId(item.id);
    try {
      await cancelFollowUp(
        item.id,
        item.version,
        code,
        getStableKey(
          keys.current,
          `cancel:${item.id}:${item.version}:${code}`,
          `follow-up-cancel:${item.id}:${item.version}:${code}`,
        ),
      );
      await refresh();
    } catch (requestError) {
      setStatus("error");
      setMessage(errorMessage(requestError));
    } finally {
      setWorkingId(undefined);
    }
  }

  return (
    <section aria-label="随访任务" className="follow-up-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">随访</p>
          <h2>随访任务</h2>
          <p>
            仅记录员工待办，不发送患者消息，也不会自动产生诊断、处方或治疗建议。
          </p>
        </div>
      </header>
      <Card
        className="follow-up-panel"
        title="员工随访"
        action={
          <label className="appointment-date-filter">
            <span>到期日期</span>
            <input
              aria-label="随访到期日期"
              onChange={(event) => setDate(event.target.value)}
              type="date"
              value={date}
            />
          </label>
        }
      >
        <p className="appointment-board__guidance">
          仅记录员工待办，不发送患者消息，也不会自动产生诊断、处方或治疗建议。
        </p>
        {encounter && status === "ready" && (
          <div className="follow-up-create" aria-label="创建当前接诊随访">
            <label>
              随访时间（诊所时区）
              <input
                onChange={(event) => setDueAt(event.target.value)}
                type="datetime-local"
                value={dueAt}
              />
            </label>
            <label>
              类型
              <select
                onChange={(event) =>
                  setReasonCode(
                    event.target.value as FollowUpSummary["reasonCode"],
                  )
                }
                value={reasonCode}
              >
                <option value="ROUTINE">常规随访</option>
                <option value="SYMPTOM_CHECK">症状回访</option>
                <option value="RESULT_REVIEW">结果复核</option>
                <option value="MEDICATION_REVIEW">用药复核</option>
              </select>
            </label>
            <Button
              disabled={!dueAt || workingId === "create"}
              onClick={() => void create()}
            >
              {workingId === "create" ? "正在创建…" : "创建随访"}
            </Button>
          </div>
        )}
        {status === "loading" && <p role="status">正在读取随访…</p>}
        {(status === "disabled" || status === "error") && (
          <div className="form-error" role="alert">
            {message}
          </div>
        )}
        {status === "ready" && items.length === 0 && (
          <p>该日期没有随访任务。</p>
        )}
        {status === "ready" && items.length > 0 && (
          <ol className="appointment-time-rail">
            {items.map((item) => {
              const statusMeta = statusCopy[item.status];
              return (
                <li className="appointment-row" key={item.id}>
                  <time dateTime={item.dueAt}>
                    {new Intl.DateTimeFormat("zh-CN", {
                      timeZone: "Asia/Shanghai",
                      hour: "2-digit",
                      minute: "2-digit",
                      hour12: false,
                    }).format(new Date(item.dueAt))}
                  </time>
                  <div className="appointment-row__body">
                    <div>
                      <strong>{item.patient.displayName}</strong>
                      <span>{reasonCopy[item.reasonCode]}</span>
                    </div>
                    <StatusBadge tone={statusMeta.tone}>
                      {statusMeta.label}
                    </StatusBadge>
                  </div>
                  {item.status === "requested" && (
                    <div className="appointment-row__actions">
                      <Button
                        disabled={workingId === item.id}
                        onClick={() => void complete(item)}
                        variant="primary"
                      >
                        标记完成
                      </Button>
                      <select
                        aria-label={`取消随访原因 ${item.patient.displayName}`}
                        onChange={(event) =>
                          setCancellationCodes((current) => ({
                            ...current,
                            [item.id]: event.target.value as NonNullable<
                              FollowUpSummary["cancellationCode"]
                            >,
                          }))
                        }
                        value={cancellationCodes[item.id] ?? ""}
                      >
                        <option value="">选择取消原因</option>
                        <option value="NO_LONGER_NEEDED">不再需要</option>
                        <option value="DUPLICATE">重复任务</option>
                        <option value="ENTERED_IN_ERROR">录入错误</option>
                      </select>
                      <Button
                        disabled={
                          workingId === item.id || !cancellationCodes[item.id]
                        }
                        onClick={() => void cancel(item)}
                        variant="quiet"
                      >
                        取消随访
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </Card>
    </section>
  );
}
