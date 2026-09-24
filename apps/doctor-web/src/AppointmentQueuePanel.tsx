import { useEffect, useRef, useState } from "react";
import { Button, Card, StatusBadge } from "@ai-clinic/ui";
import {
  cancelAppointment,
  ClinicApiError,
  listAppointments,
  markAppointmentArrived,
  type AppointmentSummary,
} from "./api/clinic-api";
import { errorMessage, getStableKey } from "./workspace/ui-helpers";

type CancellationCode = NonNullable<AppointmentSummary["cancellationCode"]>;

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

function timeLabel(value: string): string {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}

const statusCopy = {
  booked: { label: "已预约", tone: "info" as const },
  arrived: { label: "已到诊，等待接诊", tone: "warning" as const },
  cancelled: { label: "已取消", tone: "neutral" as const },
};

export function AppointmentQueuePanel({
  hideActionsBar = false,
  onBook,
  onDirectVisit,
  refreshToken = 0,
}: {
  hideActionsBar?: boolean;
  onBook: () => void;
  onDirectVisit: () => void;
  refreshToken?: number;
}) {
  const [date, setDate] = useState(clinicToday);
  const [appointments, setAppointments] = useState<AppointmentSummary[]>([]);
  const [status, setStatus] = useState<
    "loading" | "ready" | "disabled" | "error"
  >("loading");
  const [message, setMessage] = useState("");
  const [workingId, setWorkingId] = useState<string>();
  const [cancellationCodes, setCancellationCodes] = useState<
    Record<string, CancellationCode | "">
  >({});
  const keys = useRef(new Map<string, string>());

  async function loadAppointments(): Promise<AppointmentSummary[]> {
    return listAppointments(date);
  }

  async function refresh() {
    setStatus("loading");
    try {
      const result = await loadAppointments();
      setAppointments(result);
      setStatus("ready");
      setMessage("");
    } catch (requestError) {
      if (
        requestError instanceof ClinicApiError &&
        requestError.code === "APPOINTMENT_MODULE_DISABLED"
      ) {
        setStatus("disabled");
        setMessage("当前诊所未启用预约模块；直接接诊仍可使用。");
      } else {
        setStatus("error");
        setMessage(errorMessage(requestError));
      }
    }
  }

  useEffect(() => {
    let active = true;
    setStatus("loading");
    void loadAppointments()
      .then((result) => {
        if (!active) return;
        setAppointments(result);
        setStatus("ready");
        setMessage("");
      })
      .catch((requestError: unknown) => {
        if (!active) return;
        if (
          requestError instanceof ClinicApiError &&
          requestError.code === "APPOINTMENT_MODULE_DISABLED"
        ) {
          setStatus("disabled");
          setMessage("当前诊所未启用预约模块；直接接诊仍可使用。");
        } else {
          setStatus("error");
          setMessage(errorMessage(requestError));
        }
      });
    return () => {
      active = false;
    };
  }, [date, refreshToken]);

  async function arrive(appointment: AppointmentSummary) {
    setWorkingId(appointment.id);
    try {
      await markAppointmentArrived(
        appointment.id,
        appointment.version,
        getStableKey(
          keys.current,
          `arrive:${appointment.id}:${appointment.version}`,
          `arrive:${appointment.id}:${appointment.version}`,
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

  async function cancel(appointment: AppointmentSummary) {
    const code = cancellationCodes[appointment.id];
    if (!code) return;
    setWorkingId(appointment.id);
    try {
      await cancelAppointment(
        appointment.id,
        appointment.version,
        code,
        getStableKey(
          keys.current,
          `cancel:${appointment.id}:${appointment.version}:${code}`,
          `cancel:${appointment.id}:${appointment.version}:${code}`,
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

  const activeAppointments = appointments.filter(
    (appointment) => appointment.status !== "cancelled",
  );

  return (
    <section aria-label="预约与候诊队列">
      {!hideActionsBar && (
        <section className="primary-actions" aria-label="候诊快捷操作">
          <Button onClick={onDirectVisit} variant="primary">
            ＋ 直接接诊
          </Button>
          <Button onClick={onDirectVisit}>搜索患者</Button>
          <Button disabled={status !== "ready"} onClick={onBook}>
            ＋ 预约患者
          </Button>
          <span>预约是可选入口；接诊仍须再次人工确认患者。</span>
        </section>
      )}

      <Card
        className="appointment-board"
        title="预约与候诊"
        action={
          <label className="appointment-date-filter">
            <span>日期</span>
            <input
              aria-label="预约日期"
              onChange={(event) => setDate(event.target.value)}
              type="date"
              value={date}
            />
          </label>
        }
      >
        <p className="appointment-board__guidance">
          按诊所时区显示。已到诊只进入候诊队列，不会自动创建 Encounter。
        </p>
        {status === "loading" && <p role="status">正在读取预约…</p>}
        {(status === "disabled" || status === "error") && (
          <div className="form-error" role="alert">
            {message}
          </div>
        )}
        {status === "ready" && activeAppointments.length === 0 && (
          <div className="empty-state empty-state--compact">
            <strong>当天没有待处理预约</strong>
            <p>可预约患者，也可继续使用直接接诊。</p>
          </div>
        )}
        {status === "ready" && activeAppointments.length > 0 && (
          <ol className="appointment-time-rail">
            {activeAppointments.map((appointment) => {
              const statusMeta = statusCopy[appointment.status];
              return (
                <li className="appointment-row" key={appointment.id}>
                  <time dateTime={appointment.scheduledStart}>
                    {timeLabel(appointment.scheduledStart)}
                  </time>
                  <div className="appointment-row__body">
                    <div>
                      <strong>{appointment.patient.displayName}</strong>
                      <span>
                        {appointment.patient.maskedPhone ??
                          `Patient/${appointment.patient.id}`}
                      </span>
                    </div>
                    <StatusBadge tone={statusMeta.tone}>
                      {statusMeta.label}
                    </StatusBadge>
                  </div>
                  <div className="appointment-row__actions">
                    {appointment.status === "booked" && (
                      <Button
                        disabled={workingId === appointment.id}
                        onClick={() => void arrive(appointment)}
                      >
                        标记到诊
                      </Button>
                    )}
                    {appointment.status === "booked" && (
                      <>
                        <select
                          aria-label={`取消原因 ${appointment.patient.displayName}`}
                          onChange={(event) =>
                            setCancellationCodes((current) => ({
                              ...current,
                              [appointment.id]: event.target
                                .value as CancellationCode,
                            }))
                          }
                          value={cancellationCodes[appointment.id] ?? ""}
                        >
                          <option value="">选择取消原因</option>
                          <option value="PATIENT_REQUEST">患者提出</option>
                          <option value="CLINIC_REQUEST">诊所调整</option>
                          <option value="DUPLICATE">重复预约</option>
                          <option value="OTHER">其他</option>
                        </select>
                        <Button
                          disabled={
                            workingId === appointment.id ||
                            !cancellationCodes[appointment.id]
                          }
                          onClick={() => void cancel(appointment)}
                          variant="quiet"
                        >
                          取消预约
                        </Button>
                      </>
                    )}
                    {appointment.status === "arrived" && (
                      <Button onClick={onDirectVisit} variant="primary">
                        人工确认后接诊
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </Card>
    </section>
  );
}
