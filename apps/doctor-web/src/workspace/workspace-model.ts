export const clinicWorkspaceRoles = [
  "DOCTOR",
  "NURSE",
  "CLINIC_ADMIN",
  "PLATFORM_ADMIN",
] as const;

export type ClinicWorkspaceRole = (typeof clinicWorkspaceRoles)[number];

export function isClinicWorkspaceRole(
  value: unknown,
): value is ClinicWorkspaceRole {
  return (
    typeof value === "string" &&
    (clinicWorkspaceRoles as readonly string[]).includes(value)
  );
}

export const soloPerspectives = [
  { id: "CLINICAL", label: "临床接诊", icon: "🩺" },
  { id: "DISPENSE", label: "发药与库存", icon: "💊" },
  { id: "OPERATIONS", label: "诊所经营", icon: "📊" },
] as const;

export type SoloPerspective = (typeof soloPerspectives)[number]["id"];

export type IdentitySource = "OIDC_SESSION" | "LOCAL_WALKTHROUGH";

export const doctorClinicalNav = [
  "接诊看板",
  "病历采集",
  "L4 安全处方",
  "随访",
] as const;
export const doctorDispenseNav = ["药品", "发药复核"] as const;
export const clinicOperationsNav = [
  "诊所管理",
  "设备条码",
  "价目表",
  "收支",
] as const;
export const nurseNav = ["候诊排队", "生命体征", "发药复核", "随访"] as const;
export const platformAdminNav = ["服务就绪", "审计追踪", "备份状态"] as const;

export type WorkspaceNavItem =
  | (typeof doctorClinicalNav)[number]
  | (typeof doctorDispenseNav)[number]
  | (typeof clinicOperationsNav)[number]
  | (typeof nurseNav)[number]
  | (typeof platformAdminNav)[number];

export function workspaceRoleLabel(role: ClinicWorkspaceRole): string {
  return {
    DOCTOR: "医生",
    NURSE: "护士",
    CLINIC_ADMIN: "诊所管理员",
    PLATFORM_ADMIN: "平台管理员",
  }[role];
}

export function workspaceGreeting(role: ClinicWorkspaceRole): string {
  return {
    DOCTOR: "早上好，陈医生",
    NURSE: "早上好，值班护士",
    CLINIC_ADMIN: "早上好，诊所管理员",
    PLATFORM_ADMIN: "早上好，平台管理员",
  }[role];
}

export function workspaceUserChip(role: ClinicWorkspaceRole): string {
  return {
    DOCTOR: "陈医生",
    NURSE: "值班护士",
    CLINIC_ADMIN: "诊所管理员",
    PLATFORM_ADMIN: "平台管理员",
  }[role];
}

export function navigationFor(
  role: ClinicWorkspaceRole,
  perspective: SoloPerspective,
): readonly WorkspaceNavItem[] {
  if (role === "NURSE") return nurseNav;
  if (role === "CLINIC_ADMIN") return clinicOperationsNav;
  if (role === "PLATFORM_ADMIN") return platformAdminNav;
  if (perspective === "DISPENSE") return doctorDispenseNav;
  if (perspective === "OPERATIONS") return clinicOperationsNav;
  return doctorClinicalNav;
}

export function defaultNavFor(
  role: ClinicWorkspaceRole,
  perspective: SoloPerspective,
): WorkspaceNavItem {
  return navigationFor(role, perspective)[0] ?? "接诊看板";
}

export function defaultPerspective(role: ClinicWorkspaceRole): SoloPerspective {
  if (role === "CLINIC_ADMIN") return "OPERATIONS";
  if (role === "NURSE") return "DISPENSE";
  return "CLINICAL";
}
