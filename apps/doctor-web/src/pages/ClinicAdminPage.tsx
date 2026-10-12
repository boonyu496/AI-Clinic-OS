import { useEffect, useState } from "react";
import { Card, StatusBadge } from "@ai-clinic/ui";
import { OpsDevicesPanel } from "../AppOpsDevicesPanel";
import { InventoryRemindersPanel } from "../AppInventoryRemindersPanel";
import { ScribeRuntimePanel } from "../AppScribeRuntimePanel";
import { DrugErpMappingPanel } from "../AppDrugErpMappingPanel";
import {
  getClinicProfile,
  getStaffRoster,
  getWorkspaceCapabilityScope,
  type ClinicProfileReadResult,
  type StaffRosterView,
  type WorkspaceCapabilityScopeReadResult,
} from "../api/clinic-api";
import { clinicRoleLabel, errorMessage } from "../workspace/ui-helpers";
import { DiagnosisMaterialDraftPanel } from "../workspace/DiagnosisMaterialDraftPanel";

export function ClinicAdminPage() {
  const [profileState, setProfileState] = useState<
    "loading" | "ready" | "unavailable"
  >("loading");
  const [profile, setProfile] = useState<ClinicProfileReadResult>();
  const [profileError, setProfileError] = useState<string>();
  const [staffState, setStaffState] = useState<
    "loading" | "ready" | "unavailable"
  >("loading");
  const [staff, setStaff] = useState<StaffRosterView>();
  const [staffError, setStaffError] = useState<string>();
  const [scopeState, setScopeState] = useState<
    "loading" | "ready" | "unavailable"
  >("loading");
  const [capabilityScope, setCapabilityScope] =
    useState<WorkspaceCapabilityScopeReadResult>();
  const [scopeError, setScopeError] = useState<string>();

  useEffect(() => {
    let active = true;

    void getClinicProfile()
      .then((result) => {
        if (!active) return;
        setProfile(result);
        setProfileState("ready");
      })
      .catch((requestError) => {
        if (!active) return;
        setProfileError(errorMessage(requestError));
        setProfileState("unavailable");
      });

    void getStaffRoster()
      .then((result) => {
        if (!active) return;
        setStaff(result);
        setStaffState("ready");
      })
      .catch((requestError) => {
        if (!active) return;
        setStaffError(errorMessage(requestError));
        setStaffState("unavailable");
      });

    void getWorkspaceCapabilityScope()
      .then((result) => {
        if (!active) return;
        setCapabilityScope(result);
        setScopeState("ready");
      })
      .catch((requestError) => {
        if (!active) return;
        setScopeError(errorMessage(requestError));
        setScopeState("unavailable");
      });

    return () => {
      active = false;
    };
  }, []);

  const capabilityRows = capabilityScope
    ? [
        {
          label: "药品目录",
          visible: capabilityScope.scope.drugCatalogVisible,
        },
        {
          label: "库存状态",
          visible: capabilityScope.scope.inventoryStatusVisible,
        },
        {
          label: "收费壳",
          visible: capabilityScope.scope.billingShellVisible,
        },
      ]
    : [];

  return (
    <section aria-labelledby="clinic-admin-title" className="clinic-admin-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">诊所设置</p>
          <h2 id="clinic-admin-title">诊所管理</h2>
          <p>
            查看本诊所的基础资料、工作人员投影与工作台模块范围；境内转写密钥只显示已配置或未配置。
          </p>
        </div>
        <StatusBadge tone="neutral">仅查看</StatusBadge>
      </header>

      <InventoryRemindersPanel />

      <section className="clinic-admin-grid" aria-label="诊所管理概览">
        <Card title="诊所概览">
          {profileState === "loading" && (
            <div className="clinic-admin-loading" role="status">
              正在读取诊所资料…
            </div>
          )}
          {profileState === "unavailable" && (
            <div className="clinic-admin-unavailable" role="alert">
              <strong>诊所资料暂不可用</strong>
              <span>{profileError}</span>
            </div>
          )}
          {profileState === "ready" && profile?.state === "not-configured" && (
            <div className="empty-state empty-state--compact">
              <span aria-hidden="true" className="empty-icon">
                ·
              </span>
              <strong>诊所资料尚未配置</strong>
              <p>当前只显示配置状态；资料维护将在后续独立切片中受控提供。</p>
            </div>
          )}
          {profileState === "ready" &&
            profile?.state === "configured" &&
            profile.profile && (
              <dl className="clinic-admin-details">
                <div>
                  <dt>诊所名称</dt>
                  <dd>{profile.profile.displayName}</dd>
                </div>
                <div>
                  <dt>时区</dt>
                  <dd>{profile.profile.timezone ?? "未记录"}</dd>
                </div>
                <div>
                  <dt>联系电话</dt>
                  <dd>{profile.profile.phone ?? "未记录"}</dd>
                </div>
                <div>
                  <dt>地址</dt>
                  <dd>{profile.profile.addressText ?? "未记录"}</dd>
                </div>
              </dl>
            )}
        </Card>

        <Card title="工作人员">
          {staffState === "loading" && (
            <div className="clinic-admin-loading" role="status">
              正在读取工作人员投影…
            </div>
          )}
          {staffState === "unavailable" && (
            <div className="clinic-admin-unavailable" role="alert">
              <strong>工作人员名单暂不可用</strong>
              <span>{staffError}</span>
              <span>不会以空名单替代未知的人员来源状态。</span>
            </div>
          )}
          {staffState === "ready" && staff?.state === "empty" && (
            <div className="empty-state empty-state--compact">
              <span aria-hidden="true" className="empty-icon">
                ·
              </span>
              <strong>尚无可显示的医生或护士</strong>
              <p>名单只聚合已有成员、岗位与资格投影，不在此创建人员数据。</p>
            </div>
          )}
          {staffState === "ready" && staff?.state === "available" && (
            <ul className="clinic-admin-staff-list">
              {staff.staff.map((entry) => (
                <li key={entry.membershipId}>
                  <div>
                    <strong>{entry.displayName ?? "姓名未提供"}</strong>
                    <span>
                      岗位：{entry.roles.map(clinicRoleLabel).join("、")}
                    </span>
                    <span>
                      资格：
                      {entry.qualificationSummary === "physician-confirmed"
                        ? "医师资格已确认"
                        : "未确认医师资格"}
                    </span>
                  </div>
                  <StatusBadge tone="success">在岗</StatusBadge>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="能力范围">
          {scopeState === "loading" && (
            <div className="clinic-admin-loading" role="status">
              正在读取工作台能力范围…
            </div>
          )}
          {scopeState === "unavailable" && (
            <div className="clinic-admin-unavailable" role="alert">
              <strong>能力范围暂不可用</strong>
              <span>{scopeError}</span>
            </div>
          )}
          {scopeState === "ready" && capabilityScope && (
            <>
              <StatusBadge
                tone={
                  capabilityScope.state === "configured" ? "success" : "warning"
                }
              >
                {capabilityScope.state === "configured"
                  ? "configured"
                  : "implicit-default"}
              </StatusBadge>
              <ul className="clinic-admin-capability-list">
                {capabilityRows.map((capability) => (
                  <li key={capability.label}>
                    <span>{capability.label}</span>
                    <StatusBadge
                      tone={capability.visible ? "success" : "neutral"}
                    >
                      {capability.visible ? "可见" : "隐藏"}
                    </StatusBadge>
                  </li>
                ))}
              </ul>
              <p className="clinic-admin-notice">
                此范围只决定 UI 模块是否显示；不会授予权限、改变临床资格，或影响
                AI 安全、审计和人工确认。
              </p>
            </>
          )}
        </Card>
      </section>

      <DrugErpMappingPanel />
      <DiagnosisMaterialDraftPanel />

      <ScribeRuntimePanel />

      <OpsDevicesPanel allowWrite />

      <p className="clinic-admin-page__notice">
        除目录资料草稿收集、设备角色到通用打印/HID
        通道的映射、境内转写密钥代管与诊所医生确认的告知全文登记外，此页面不提供人员创建、邀请、角色管理、资格修改、诊所资料写入或能力范围写入。系统不会代写患者告知全文，也不会把密钥回显到页面。
      </p>
    </section>
  );
}
