import { Button } from "@ai-clinic/ui";
import {
  clinicWorkspaceRoles,
  workspaceRoleLabel,
  type ClinicWorkspaceRole,
} from "../workspace/workspace-model";

export function LocalRoleSwitcher({
  onSelect,
}: {
  onSelect: (role: ClinicWorkspaceRole) => void;
}) {
  return (
    <section
      aria-labelledby="local-role-switcher-title"
      className="local-role-switcher"
    >
      <p className="eyebrow">Local walkthrough</p>
      <h2 id="local-role-switcher-title">工作台角色切换（仅开发/演练）</h2>
      <p>
        这不是员工登录，也不会签发访问令牌或服务器会话。选择角色只用于走查对应工作台外壳。
      </p>
      <div className="local-role-switcher__actions">
        {clinicWorkspaceRoles
          .filter((role) => role !== "PLATFORM_ADMIN")
          .map((role) => (
            <Button
              key={role}
              onClick={() => onSelect(role)}
              type="button"
              variant={role === "DOCTOR" ? "primary" : "secondary"}
            >
              以{workspaceRoleLabel(role)}进入
            </Button>
          ))}
        <Button
          onClick={() => onSelect("PLATFORM_ADMIN")}
          type="button"
          variant="quiet"
        >
          以平台管理员进入
        </Button>
      </div>
    </section>
  );
}
