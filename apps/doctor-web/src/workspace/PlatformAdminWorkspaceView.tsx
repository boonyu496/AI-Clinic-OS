import { Card, StatusBadge } from "@ai-clinic/ui";
import { useEffect, useState } from "react";
import { PlatformProviderSecretsPanel } from "../AppPlatformProviderSecretsPanel";
import {
  getPlatformTenantClinics,
  type PlatformClinicRecord,
} from "../api/clinic-api";
import type { ClinicalReadiness } from "./ui-helpers";
import type { WorkspaceNavItem } from "./workspace-model";
import { FoundationStatus } from "./clinical-readiness";
import { PlatformClinicDirectoryPanel } from "./PlatformClinicDirectoryPanel";
import { PlatformDiagnosisCodeCatalogPanel } from "./PlatformDiagnosisCodeCatalogPanel";

export function PlatformAdminWorkspaceView({
  activeNav,
  readiness,
}: {
  activeNav: WorkspaceNavItem;
  readiness: ClinicalReadiness;
}) {
  const [selectedClinic, setSelectedClinic] = useState<PlatformClinicRecord>();

  useEffect(() => {
    let cancelled = false;
    void getPlatformTenantClinics()
      .then((clinics) => {
        if (cancelled || clinics.length === 0) return;
        setSelectedClinic((current) => {
          if (current) {
            const refreshed = clinics.find(
              (clinic) =>
                clinic.tenantId === current.tenantId &&
                clinic.clinicId === current.clinicId,
            );
            if (refreshed) return refreshed;
          }
          return clinics[0];
        });
      })
      .catch(() => {
        // Directory and secrets panels surface the same clinic-catalog error.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (activeNav === "诊所管理") {
    return (
      <PlatformClinicDirectoryPanel
        {...(selectedClinic ? { selectedClinic } : {})}
        onSelectClinic={setSelectedClinic}
      />
    );
  }
  if (activeNav === "诊断编码") {
    return <PlatformDiagnosisCodeCatalogPanel />;
  }
  if (activeNav === "密钥与能力") {
    return (
      <PlatformProviderSecretsPanel
        {...(selectedClinic ? { selectedClinic } : {})}
        onClinicChange={setSelectedClinic}
      />
    );
  }
  if (activeNav === "审计追踪") {
    return (
      <section aria-label="只读审计追踪">
        <header className="page-heading">
          <div>
            <p className="eyebrow">只读审计</p>
            <h2>只读审计追踪日志扫描</h2>
            <p>
              平台管理员不得查看患者病历或签发处方。审计访问本身必须可审计。
            </p>
          </div>
          <StatusBadge tone="neutral">受保护外壳</StatusBadge>
        </header>
        <Card title="审计扫描">
          <div className="empty-state empty-state--compact">
            <strong>审计扫描入口尚未配置</strong>
            <p>
              当前不返回审计事件正文、患者标识或经营明细。空结果不是“无审计”，也不是下载全部。
            </p>
          </div>
        </Card>
      </section>
    );
  }

  if (activeNav === "备份状态") {
    return (
      <section aria-label="系统备份状态">
        <header className="page-heading">
          <div>
            <p className="eyebrow">备份状态</p>
            <h2>系统备份状态</h2>
            <p>备份状态不是临床记录，也不是经营对账结果。</p>
          </div>
          <StatusBadge tone="neutral">非事实源</StatusBadge>
        </header>
        <Card title="备份读取">
          <div className="empty-state empty-state--compact">
            <strong>备份状态读取尚未配置</strong>
            <p>不会编造 RPO/RTO 或恢复成功。恢复演练仍以独立运维工单为准。</p>
          </div>
        </Card>
      </section>
    );
  }

  return (
    <section aria-label="服务就绪探针">
      <header className="page-heading">
        <div>
          <p className="eyebrow">平台探针</p>
          <h2>服务就绪探针</h2>
          <p>
            只报告工作台能否继续手工流程。就绪不等于生产可用，也不包含患者数据。
          </p>
        </div>
        <FoundationStatus state={readiness} />
      </header>
      <Card title="临床平台探针">
        <dl className="clinic-admin-details">
          <div>
            <dt>探针</dt>
            <dd>/api/health/ready</dd>
          </div>
          <div>
            <dt>当前状态</dt>
            <dd>{readinessLabel(readiness)}</dd>
          </div>
          <div>
            <dt>患者数据</dt>
            <dd>不包含</dd>
          </div>
        </dl>
      </Card>
    </section>
  );
}

function readinessLabel(state: ClinicalReadiness): string {
  return {
    checking: "正在检查",
    ready: "临床平台就绪",
    unconfigured: "临床平台未配置",
    unavailable: "临床平台不可用",
  }[state];
}
