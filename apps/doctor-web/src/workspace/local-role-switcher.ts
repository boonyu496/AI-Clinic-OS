export function isLocalRoleSwitcherEnabled(
  env: {
    DEV?: boolean;
    PROD?: boolean;
    VITE_ALLOW_LOCAL_ROLE_SWITCHER?: string;
  } = import.meta.env,
): boolean {
  if (env.PROD) return false;
  return Boolean(env.DEV) || env.VITE_ALLOW_LOCAL_ROLE_SWITCHER === "true";
}
