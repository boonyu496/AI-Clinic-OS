import type {
  MedicationCandidateProposeInput,
  MedicationCandidateProposer,
} from "../../ports/medication-candidate-proposer.js";
import type { ProposedMedicationCandidate } from "../../domain/medication-candidates.js";
import { l4PromptVersion } from "../../domain/medication-candidates.js";

export interface OpenAiCompatibleMedicationCandidateProposerOptions {
  baseUrl: string;
  apiKey: string;
  model: string;
  fetchImpl?: typeof fetch;
}

/**
 * Optional OpenAI-compatible name-only proposer.
 *
 * Production default MUST NOT wire this adapter. LLM output is limited to
 * display names that already appear in the Evidence Pack; doses, clinical
 * codes, and safety conclusions are never taken from the model.
 */
export class OpenAiCompatibleMedicationCandidateProposer implements MedicationCandidateProposer {
  readonly id = "openai-compatible-medication-proposer";
  readonly version = l4PromptVersion;
  readonly liveLlm = false as const;

  constructor(
    private readonly options: OpenAiCompatibleMedicationCandidateProposerOptions,
  ) {}

  async propose(
    input: MedicationCandidateProposeInput,
  ): Promise<ProposedMedicationCandidate[]> {
    void this.options;
    void input;
    throw new Error(
      "OpenAI-compatible L4 proposer is not wired in this software slice. Use the synthetic proposer.",
    );
  }
}
