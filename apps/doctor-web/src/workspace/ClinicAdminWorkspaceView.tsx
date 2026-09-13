import { BillingPanel } from "../AppBillingPanel";
import { OpsDevicesPanel } from "../AppOpsDevicesPanel";
import { ClinicAdminPage } from "../pages/ClinicAdminPage";
import type { WorkspaceNavItem } from "./workspace-model";

export function ClinicAdminWorkspaceView({
  activeNav,
  encounterId,
  onNavigate,
}: {
  activeNav: WorkspaceNavItem;
  encounterId?: string | undefined;
  onNavigate?: (item: WorkspaceNavItem) => void;
}) {
  const resolvedNav =
    activeNav === "诊所设置" || activeNav === "诊所管理"
      ? "诊所管理"
      : activeNav;
  const showOpsTabs = Boolean(onNavigate);

  const page =
    resolvedNav === "设备条码" ? (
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
    ) : resolvedNav === "价目表" ? (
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
    ) : resolvedNav === "收支" ? (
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
    ) : (
      <ClinicAdminPage />
    );

  if (!showOpsTabs || !onNavigate) {
    return page;
  }

  const opsItems = [
    { id: "诊所管理", detail: "资料、人员与能力范围" },
    { id: "设备条码", detail: "打印通道与扫码" },
    { id: "价目表", detail: "服务项目来源" },
    { id: "收支", detail: "收费、退款与日结" },
  ] as const;

  return (
    <>
      <div aria-label="诊所经营分区" className="ops-subnav" role="group">
        {opsItems.map((item) => (
          <button
            aria-label={item.id}
            aria-pressed={resolvedNav === item.id}
            className={
              resolvedNav === item.id
                ? "ops-subnav__item ops-subnav__item--active"
                : "ops-subnav__item"
            }
            key={item.id}
            onClick={() => onNavigate(item.id)}
            type="button"
          >
            <strong>{item.id}</strong>
            <span aria-hidden="true">{item.detail}</span>
          </button>
        ))}
      </div>
      {page}
    </>
  );
}
