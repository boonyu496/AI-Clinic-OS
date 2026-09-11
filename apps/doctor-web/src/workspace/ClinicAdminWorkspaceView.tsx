import { BillingPanel } from "../AppBillingPanel";
import { OpsDevicesPanel } from "../AppOpsDevicesPanel";
import { ClinicAdminPage } from "../pages/ClinicAdminPage";
import type { WorkspaceNavItem } from "./workspace-model";

export function ClinicAdminWorkspaceView({
  activeNav,
  encounterId,
}: {
  activeNav: WorkspaceNavItem;
  encounterId?: string | undefined;
}) {
  if (activeNav === "设备条码") {
    return (
      <section aria-label="设备条码绑定">
        <header className="page-heading">
          <div>
            <p className="eyebrow">Clinic operations</p>
            <h2>设备条码绑定</h2>
            <p>设备角色到通用打印 / HID 通道的映射。不在此创建人员或资格。</p>
          </div>
        </header>
        <OpsDevicesPanel allowWrite />
      </section>
    );
  }

  if (activeNav === "价目表") {
    return (
      <section aria-label="价目表维护">
        <header className="page-heading">
          <div>
            <p className="eyebrow">Price list</p>
            <h2>价目表维护</h2>
            <p>
              服务项目来自经营系统。此页不构成临床建议，也不把收费写成病历。
            </p>
          </div>
        </header>
        <BillingPanel encounterId={encounterId} />
      </section>
    );
  }

  if (activeNav === "收支") {
    return (
      <section aria-label="收支日结与退费审计">
        <header className="page-heading">
          <div>
            <p className="eyebrow">Daily close</p>
            <h2>收支日结与退费审计</h2>
            <p>
              收费、退款和日结由 ERP 经营事实源提供。差异只显示，不自动调账。
            </p>
          </div>
        </header>
        <BillingPanel encounterId={encounterId} />
      </section>
    );
  }

  return <ClinicAdminPage />;
}
