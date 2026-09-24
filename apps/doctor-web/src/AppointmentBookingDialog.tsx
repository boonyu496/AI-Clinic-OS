import { useEffect, useRef, useState } from "react";
import { Button } from "@ai-clinic/ui";
import {
  confirmPatient,
  createAppointment,
  searchPatients,
  type AppointmentSummary,
  type PatientCandidate,
} from "./api/clinic-api";
import {
  errorMessage,
  genderLabel,
  getStableKey,
} from "./workspace/ui-helpers";

function toClinicOffsetDateTime(value: string): string {
  return `${value.length === 16 ? `${value}:00` : value}+08:00`;
}

export function AppointmentBookingDialog({
  available,
  onBooked,
  onClose,
}: {
  available: boolean;
  onBooked: (appointment: AppointmentSummary) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [patientNumber, setPatientNumber] = useState("");
  const [scheduledStart, setScheduledStart] = useState("");
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [reasonCode, setReasonCode] =
    useState<AppointmentSummary["reasonCode"]>("FOLLOW_UP");
  const [candidates, setCandidates] = useState<PatientCandidate[]>([]);
  const [searched, setSearched] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string>();
  const [booked, setBooked] = useState<AppointmentSummary>();
  const keys = useRef(new Map<string, string>());

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  async function findPatients(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim() && !phone.trim() && !patientNumber.trim()) {
      setError("请至少输入姓名、手机号或患者号。");
      return;
    }
    setWorking(true);
    setError(undefined);
    try {
      setCandidates(
        await searchPatients({
          ...(name.trim() ? { name: name.trim() } : {}),
          ...(phone.trim() ? { phone: phone.trim() } : {}),
          ...(patientNumber.trim()
            ? { patientNumber: patientNumber.trim() }
            : {}),
        }),
      );
      setSearched(true);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setWorking(false);
    }
  }

  async function book(patient: PatientCandidate) {
    if (!scheduledStart) {
      setError("请选择预约日期和时间。");
      return;
    }
    setWorking(true);
    setError(undefined);
    try {
      const confirmation = await confirmPatient(
        patient.id,
        getStableKey(
          keys.current,
          `appointment-confirm:${patient.id}`,
          `appointment-confirm:${patient.id}`,
        ),
      );
      const appointment = await createAppointment(
        {
          patientId: patient.id,
          confirmationId: confirmation.id,
          scheduledStart: toClinicOffsetDateTime(scheduledStart),
          durationMinutes,
          reasonCode,
        },
        getStableKey(
          keys.current,
          `appointment:${patient.id}:${scheduledStart}:${durationMinutes}:${reasonCode}`,
          `appointment:${patient.id}:${scheduledStart}:${durationMinutes}:${reasonCode}`,
        ),
      );
      setBooked(appointment);
      onBooked(appointment);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setWorking(false);
    }
  }

  return (
    <div
      aria-labelledby="appointment-booking-title"
      aria-modal="true"
      className="dialog-backdrop"
      role="dialog"
    >
      <section className="appointment-booking-dialog dialog-card">
        <header className="dialog-header">
          <div>
            <p className="eyebrow">员工预约</p>
            <h2 id="appointment-booking-title">预约患者</h2>
          </div>
          <Button aria-label="关闭预约患者" onClick={onClose} variant="quiet">
            关闭
          </Button>
        </header>

        {!available ? (
          <div className="development-gate" role="status">
            <strong>临床平台尚未就绪</strong>
            <span>Appointment 写入保持关闭；直接接诊不受影响。</span>
          </div>
        ) : booked ? (
          <div className="visit-success" role="status">
            <span aria-hidden="true">✓</span>
            <strong>预约已创建</strong>
            <p>
              {booked.patient.displayName} · {booked.scheduledStart}
            </p>
            <Button onClick={onClose} variant="primary">
              返回候诊队列
            </Button>
          </div>
        ) : (
          <>
            <p className="dialog-guidance">
              仅预约既有患者。先搜索并人工核对脱敏信息；系统不会自动匹配。
            </p>
            <form className="quick-visit-form" onSubmit={findPatients}>
              <label>
                姓名
                <input
                  autoComplete="off"
                  onChange={(event) => setName(event.target.value)}
                  value={name}
                />
              </label>
              <label>
                手机号
                <input
                  autoComplete="off"
                  inputMode="tel"
                  onChange={(event) => setPhone(event.target.value)}
                  type="tel"
                  value={phone}
                />
              </label>
              <label>
                患者号
                <input
                  autoComplete="off"
                  onChange={(event) => setPatientNumber(event.target.value)}
                  value={patientNumber}
                />
              </label>
              <div className="form-row">
                <label>
                  预约时间（诊所时区）
                  <input
                    onChange={(event) => setScheduledStart(event.target.value)}
                    type="datetime-local"
                    value={scheduledStart}
                  />
                </label>
                <label>
                  时长
                  <select
                    onChange={(event) =>
                      setDurationMinutes(Number(event.target.value))
                    }
                    value={durationMinutes}
                  >
                    <option value={15}>15 分钟</option>
                    <option value={30}>30 分钟</option>
                    <option value={45}>45 分钟</option>
                    <option value={60}>60 分钟</option>
                  </select>
                </label>
              </div>
              <label>
                预约类型
                <select
                  onChange={(event) =>
                    setReasonCode(
                      event.target.value as AppointmentSummary["reasonCode"],
                    )
                  }
                  value={reasonCode}
                >
                  <option value="NEW_CONCERN">新问题</option>
                  <option value="FOLLOW_UP">复诊</option>
                  <option value="ROUTINE">常规就诊</option>
                  <option value="OTHER">其他</option>
                </select>
              </label>
              <Button disabled={working} type="submit" variant="primary">
                {working ? "正在处理…" : "搜索历史患者"}
              </Button>
            </form>

            {error && (
              <div className="form-error" role="alert">
                {error}
              </div>
            )}

            {searched && (
              <section
                aria-label="预约患者搜索结果"
                className="candidate-results"
              >
                <div className="candidate-results__heading">
                  <strong>
                    {candidates.length > 0
                      ? `发现 ${candidates.length} 位候选患者`
                      : "未找到历史患者"}
                  </strong>
                  <span>候选不等于匹配结果，必须人工确认。</span>
                </div>
                {candidates.map((candidate) => (
                  <article className="patient-candidate" key={candidate.id}>
                    <div>
                      <strong>{candidate.displayName}</strong>
                      <span>
                        {genderLabel(candidate.gender)}
                        {candidate.birthDate ? ` · ${candidate.birthDate}` : ""}
                      </span>
                      {candidate.maskedPhone && (
                        <span>手机号：{candidate.maskedPhone}</span>
                      )}
                      {candidate.patientNumber && (
                        <span>患者号：{candidate.patientNumber}</span>
                      )}
                    </div>
                    <Button
                      disabled={working || !scheduledStart}
                      onClick={() => void book(candidate)}
                    >
                      确认患者并预约
                    </Button>
                  </article>
                ))}
                {candidates.length === 0 && (
                  <p>请先通过直接接诊安全创建新患者，本阶段不重复建档入口。</p>
                )}
              </section>
            )}
          </>
        )}
      </section>
    </div>
  );
}
