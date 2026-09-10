/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_CLINIC_TENANT_ID?: string;
  readonly VITE_CLINIC_ID?: string;
  readonly VITE_STAFF_OIDC_ISSUER?: string;
  readonly VITE_STAFF_OIDC_CLIENT_ID?: string;
  readonly VITE_STAFF_OIDC_AUTHORIZATION_ENDPOINT?: string;
  readonly VITE_STAFF_OIDC_TOKEN_ENDPOINT?: string;
  readonly VITE_STAFF_OIDC_REDIRECT_URI?: string;
  readonly VITE_STAFF_OIDC_SCOPE?: string;
  readonly VITE_STAFF_OIDC_END_SESSION_ENDPOINT?: string;
  readonly VITE_ALLOW_LOCAL_ROLE_SWITCHER?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
