import type { ResourceScope } from "../domain/authorization.js";
import type { WorkspaceCapabilityScopeReadResult } from "../domain/clinic-admin.js";

/**
 * Reads fixed UI module visibility for one clinic. Its result is not an
 * authorization decision and must not alter clinical or AI safety controls.
 */
export interface WorkspaceCapabilityScopeReader {
  read(scope: ResourceScope): Promise<WorkspaceCapabilityScopeReadResult>;
}
