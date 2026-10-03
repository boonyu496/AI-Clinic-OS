import {
  implicitWorkspaceCapabilityScope,
  type WorkspaceCapabilityScopeReadResult,
} from "../../domain/clinic-admin.js";
import type { WorkspaceCapabilityScopeReader } from "../../ports/workspace-capability-scope-reader.js";

/**
 * Explicit 03A fallback while editable scope persistence is deferred to 03C.
 * The result controls only UI visibility and is never an authorization input.
 */
export class ImplicitWorkspaceCapabilityScopeReader implements WorkspaceCapabilityScopeReader {
  async read(): Promise<WorkspaceCapabilityScopeReadResult> {
    return {
      state: "implicit-default",
      scope: implicitWorkspaceCapabilityScope,
    };
  }
}
