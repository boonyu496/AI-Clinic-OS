import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClinicalScribePanel } from "./AppClinicalScribePanel";

const api = vi.hoisted(() => ({
  getClinicalScribeCapability: vi.fn(),
  getClinicalScribeSession: vi.fn(),
  getClinicalScribeTranscript: vi.fn(),
  startClinicalScribeSession: vi.fn(),
  transitionClinicalScribeSession: vi.fn(),
  deleteClinicalScribeAudio: vi.fn(),
  transcribeClinicalScribeSession: vi.fn(),
  uploadClinicalScribeAudio: vi.fn(),
  labelClinicalScribeSpeaker: vi.fn(),
  generateClinicalScribeNoteDraft: vi.fn(),
  getClinicalScribeNoteDraft: vi.fn(),
}));

vi.mock("./api/clinic-api", () => api);

const material = {
  version: "test-consent-v1",
  displayText:
    "测试专用：我已知晓本次问诊将录音，并可随时暂停、停止或撤回同意。",
  contentSha256: "a".repeat(64),
  syntheticTestOnly: true,
};

const session = {
  id: "session-1",
  encounterId: "encounter-1",
  status: "RECORDING" as const,
  storageState: "READY" as const,
  version: 1,
  startedAt: "2026-09-06T10:00:00.000Z",
  updatedAt: "2026-09-06T10:00:00.000Z",
  expiresAt: "2026-09-07T10:00:00.000Z",
  consent: {
    materialVersion: material.version,
    subject: "PATIENT" as const,
    method: "VERBAL" as const,
    confirmedAt: "2026-09-06T10:00:00.000Z",
  },
};

beforeEach(() => {
  api.getClinicalScribeSession.mockResolvedValue(null);
  api.getClinicalScribeTranscript.mockResolvedValue(null);
  api.getClinicalScribeNoteDraft.mockResolvedValue(null);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ClinicalScribePanel", () => {
  it("keeps recording closed when approved consent material is unavailable", async () => {
    api.getClinicalScribeCapability.mockResolvedValue({
      state: "UNAVAILABLE_CONSENT_MATERIAL",
      material: null,
    });

    render(<ClinicalScribePanel encounterId="encounter-1" />);

    expect(
      await screen.findByText(
        "尚无经批准、可核验版本的知情同意文本。录音保持关闭。",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "开始录音" }),
    ).not.toBeInTheDocument();
  });

  it("keeps recording closed when the ASR secret is not configured", async () => {
    api.getClinicalScribeCapability.mockResolvedValue({
      state: "UNAVAILABLE_PROVIDER_SECRET",
      mode: "MANUAL_WORKFLOW_ONLY",
      manualDraftAllowed: true,
      material: null,
    });
    render(<ClinicalScribePanel encounterId="encounter-1" />);
    expect(
      await screen.findByText(
        "转写密钥尚未在诊所管理后台配置。录音保持关闭，请继续手工病历。",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "开始录音" }),
    ).not.toBeInTheDocument();
  });

  it("requires explicit confirmation and sends the displayed material identity", async () => {
    api.getClinicalScribeCapability.mockResolvedValue({
      state: "READY",
      material,
    });
    api.startClinicalScribeSession.mockResolvedValue(session);
    render(<ClinicalScribePanel encounterId="encounter-1" />);

    const start = await screen.findByRole("button", { name: "开始录音" });
    expect(start).toBeDisabled();
    expect(
      screen.getByRole("heading", { name: "AI 辅助病历" }),
    ).toBeInTheDocument();
    expect(start.closest(".scribe-record-controls")).not.toBeNull();
    expect(start.closest(".scribe-card__toolbar")).not.toBeNull();
    expect(start.closest(".ai-assistant__header")).toBeNull();
    expect(await screen.findByText("准备开始录音")).toBeInTheDocument();
    expect(
      screen.getByText("确认已完成告知/同意后主动开始"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("测试材料：不得用于真实患者或真实录音。"),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("checkbox", {
        name: "我已向上述主体展示并说明此版本文本，且已获得明确同意。",
      }),
    );
    fireEvent.click(start);

    await waitFor(() =>
      expect(api.startClinicalScribeSession).toHaveBeenCalled(),
    );
    expect(api.startClinicalScribeSession).toHaveBeenCalledWith(
      expect.objectContaining({
        encounterId: "encounter-1",
        consent: expect.objectContaining({
          materialVersion: material.version,
          materialContentSha256: material.contentSha256,
          explicitlyConfirmed: true,
        }),
      }),
    );
    expect(await screen.findByText("● 录音中")).toBeInTheDocument();
  });

  it("uses optimistic versioning when pausing an active session", async () => {
    api.getClinicalScribeCapability.mockResolvedValue({
      state: "READY",
      material,
    });
    api.getClinicalScribeSession.mockResolvedValue(session);
    api.transitionClinicalScribeSession.mockResolvedValue({
      ...session,
      status: "PAUSED",
      version: 2,
    });
    render(<ClinicalScribePanel encounterId="encounter-1" />);

    fireEvent.click(await screen.findByRole("button", { name: "暂停" }));

    await waitFor(() =>
      expect(api.transitionClinicalScribeSession).toHaveBeenCalledWith(
        expect.objectContaining({
          encounterId: "encounter-1",
          sessionId: "session-1",
          action: "PAUSE",
          expectedVersion: 1,
        }),
      ),
    );
    expect(await screen.findByText("● 已暂停")).toBeInTheDocument();
  });

  it("stops recording and generates a working-layer draft from the primary action", async () => {
    const onConfirmAdopt = vi.fn();
    const transcript = {
      id: "transcript-1",
      sessionId: "session-1",
      encounterId: "encounter-1",
      version: 1,
      language: "zh-CN",
      spans: [
        {
          id: "span-1",
          startMs: 0,
          endMs: 800,
          originalText: "头痛",
          revisedText: "头痛",
          speaker: "UNKNOWN" as const,
          speakerLabeledByClinician: false,
          asrConfidence: 0.9,
          uncertainty: "NONE" as const,
          reviewStatus: "UNREVIEWED" as const,
        },
      ],
    };
    api.getClinicalScribeCapability.mockResolvedValue({
      state: "READY",
      material,
    });
    api.getClinicalScribeSession.mockResolvedValue(session);
    api.transitionClinicalScribeSession.mockResolvedValue({
      ...session,
      status: "STOPPED",
      version: 2,
    });
    api.transcribeClinicalScribeSession.mockResolvedValue(transcript);
    api.generateClinicalScribeNoteDraft.mockResolvedValue({
      id: "draft-1",
      sessionId: "session-1",
      encounterId: "encounter-1",
      formalState: "DRAFT_AI_GENERATED",
      draftOnly: true,
      fields: [
        {
          field: "CHIEF_COMPLAINT",
          text: "头痛",
          sourceSpanIds: ["span-1"],
          uncertaintyPreserved: true,
        },
      ],
      version: 1,
      createdAt: "2026-09-14T14:16:00.000Z",
    });
    render(
      <ClinicalScribePanel
        encounterId="encounter-1"
        onConfirmAdopt={onConfirmAdopt}
      />,
    );

    fireEvent.click(
      await screen.findByRole("button", { name: "结束录音并生成草稿" }),
    );

    await waitFor(() =>
      expect(api.transitionClinicalScribeSession).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "STOP",
          expectedVersion: 1,
        }),
      ),
    );
    await waitFor(() =>
      expect(api.transcribeClinicalScribeSession).toHaveBeenCalled(),
    );
    await waitFor(() =>
      expect(api.generateClinicalScribeNoteDraft).toHaveBeenCalled(),
    );
    expect(onConfirmAdopt).not.toHaveBeenCalled();
    expect(
      await screen.findByRole("button", { name: "确认采用到病历草稿" }),
    ).toBeInTheDocument();
    expect(screen.getByText("已发送到电脑端")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "确认采用到病历草稿" }));
    expect(onConfirmAdopt).toHaveBeenCalledWith({
      sourceSessionId: "session-1",
      subjective: "头痛",
    });
  });

  it("keeps manual charting available when transcription is locked", async () => {
    api.getClinicalScribeCapability.mockResolvedValue({
      state: "READY",
      material,
    });
    api.getClinicalScribeSession.mockResolvedValue({
      ...session,
      status: "STOPPED",
    });
    api.transcribeClinicalScribeSession.mockRejectedValue(
      new Error("语音转写不可用，请继续手工记录。"),
    );
    render(<ClinicalScribePanel encounterId="encounter-1" />);

    fireEvent.click(
      await screen.findByRole("button", { name: "生成转写并生成草稿" }),
    );

    expect(
      await screen.findByText("语音转写不可用，请继续手工记录。"),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/请继续手工记录。 请继续手工病历/),
    ).not.toBeInTheDocument();
  });

  it("shows offline degradation alert when service is in manual workflow mode", async () => {
    api.getClinicalScribeCapability.mockResolvedValue({
      state: "UNAVAILABLE_STORAGE",
      mode: "MANUAL_WORKFLOW_ONLY",
      manualDraftAllowed: true,
      material: null,
    });
    render(<ClinicalScribePanel encounterId="encounter-1" />);

    expect(
      await screen.findByText(
        "网络或录音服务暂时不可用，已自动降级为手工模式。医生可手工录入病历，流程不受阻。",
      ),
    ).toBeInTheDocument();
  });

  it("allows the clinician to actively destroy audio once recording is stopped", async () => {
    api.getClinicalScribeCapability.mockResolvedValue({
      state: "READY",
      material,
    });
    api.getClinicalScribeSession.mockResolvedValue({
      ...session,
      status: "STOPPED",
      storageState: "READY",
    });
    api.deleteClinicalScribeAudio.mockResolvedValue({
      ...session,
      status: "STOPPED",
      storageState: "DELETED",
    });
    render(<ClinicalScribePanel encounterId="encounter-1" />);

    fireEvent.click(await screen.findByText("更多操作"));
    const destroyBtn = await screen.findByRole("button", {
      name: "销毁音频",
    });
    expect(destroyBtn).toBeInTheDocument();

    fireEvent.click(destroyBtn);

    await waitFor(() =>
      expect(api.deleteClinicalScribeAudio).toHaveBeenCalledWith({
        encounterId: "encounter-1",
        sessionId: "session-1",
      }),
    );

    expect(
      await screen.findByText("● 录音已停止，音频已彻底销毁"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("录音容器已彻底销毁，不可恢复。"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "销毁音频" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "再录一段" }),
    ).toBeInTheDocument();
  });

  it("lets the clinician start another recording after the visit session stopped", async () => {
    api.getClinicalScribeCapability.mockResolvedValue({
      state: "READY",
      material,
    });
    api.getClinicalScribeSession.mockResolvedValue({
      ...session,
      status: "STOPPED",
      storageState: "READY",
    });
    api.startClinicalScribeSession.mockResolvedValue({
      ...session,
      id: "session-2",
      status: "RECORDING",
      version: 1,
    });
    render(<ClinicalScribePanel encounterId="encounter-1" />);

    fireEvent.click(await screen.findByRole("button", { name: "再录一段" }));
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: "我已向上述主体展示并说明此版本文本，且已获得明确同意。",
      }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "已完成告知，开始录音" }),
    );

    await waitFor(() =>
      expect(api.startClinicalScribeSession).toHaveBeenCalled(),
    );
    expect(await screen.findByText("● 录音中")).toBeInTheDocument();
  });

  it("saves a speaker label and generates a working-layer note draft from the transcribed session", async () => {
    const transcript = {
      id: "transcript-1",
      sessionId: "session-1",
      encounterId: "encounter-1",
      version: 1,
      language: "zh-CN",
      spans: [
        {
          id: "span-1",
          startMs: 0,
          endMs: 1_200,
          originalText: "然后我现在有点头痛",
          revisedText: "然后我现在有点头痛",
          speaker: "UNKNOWN" as const,
          speakerLabeledByClinician: false,
          asrConfidence: 0.4,
          uncertainty: "LOW_CONFIDENCE" as const,
          reviewStatus: "UNREVIEWED" as const,
        },
      ],
    };
    api.getClinicalScribeCapability.mockResolvedValue({
      state: "READY",
      material,
    });
    api.getClinicalScribeSession.mockResolvedValue({
      ...session,
      status: "STOPPED",
      storageState: "DELETED",
    });
    api.getClinicalScribeTranscript.mockResolvedValue(transcript);
    api.labelClinicalScribeSpeaker.mockResolvedValue({
      ...transcript,
      version: 2,
      spans: [
        {
          ...transcript.spans[0],
          speaker: "PATIENT",
          speakerLabeledByClinician: true,
          reviewStatus: "LABELED",
        },
      ],
    });
    api.generateClinicalScribeNoteDraft.mockResolvedValue({
      id: "draft-1",
      sessionId: "session-1",
      encounterId: "encounter-1",
      formalState: "DRAFT_AI_GENERATED",
      draftOnly: true,
      fields: [
        {
          field: "CHIEF_COMPLAINT",
          text: "头痛",
          sourceSpanIds: ["span-1"],
          uncertaintyPreserved: true,
        },
      ],
      version: 1,
      createdAt: "2026-09-14T14:16:00.000Z",
    });
    render(<ClinicalScribePanel encounterId="encounter-1" />);

    fireEvent.click(await screen.findByText("查看转写并标注说话人"));
    fireEvent.change(await screen.findByLabelText("说话人 span-1"), {
      target: { value: "PATIENT" },
    });
    await waitFor(() =>
      expect(api.labelClinicalScribeSpeaker).toHaveBeenCalledWith({
        encounterId: "encounter-1",
        sessionId: "session-1",
        spanId: "span-1",
        speaker: "PATIENT",
        expectedVersion: 1,
      }),
    );
    expect(await screen.findByDisplayValue("患者")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "生成病历草稿" }));
    expect(
      await screen.findByText(
        "AI 草稿待确认。确认采用后进入可编辑病历草稿，不是正式病历。",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("主诉：头痛")).toBeInTheDocument();
    expect(screen.queryByText(/未找到当前录音会话/)).not.toBeInTheDocument();
  });

  it("restores an existing working-layer draft when the visit is opened again", async () => {
    const onConfirmAdopt = vi.fn();
    api.getClinicalScribeCapability.mockResolvedValue({
      state: "READY",
      material,
    });
    api.getClinicalScribeSession.mockResolvedValue({
      ...session,
      status: "STOPPED",
      storageState: "DELETED",
    });
    api.getClinicalScribeTranscript.mockResolvedValue({
      id: "transcript-1",
      sessionId: "session-1",
      encounterId: "encounter-1",
      version: 1,
      language: "zh-CN",
      spans: [
        {
          id: "span-1",
          startMs: 0,
          endMs: 800,
          originalText: "头痛",
          revisedText: "头痛",
          speaker: "PATIENT",
          speakerLabeledByClinician: true,
          asrConfidence: 0.9,
          uncertainty: "NONE",
          reviewStatus: "LABELED",
        },
      ],
    });
    api.getClinicalScribeNoteDraft.mockResolvedValue({
      id: "draft-1",
      sessionId: "session-1",
      encounterId: "encounter-1",
      formalState: "DRAFT_AI_GENERATED",
      draftOnly: true,
      fields: [
        {
          field: "CHIEF_COMPLAINT",
          text: "头痛",
          sourceSpanIds: ["span-1"],
          uncertaintyPreserved: false,
        },
      ],
      version: 1,
      createdAt: "2026-09-14T14:16:00.000Z",
    });
    render(
      <ClinicalScribePanel
        encounterId="encounter-1"
        onConfirmAdopt={onConfirmAdopt}
      />,
    );
    expect(await screen.findByText("主诉：头痛")).toBeInTheDocument();
    expect(onConfirmAdopt).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "确认采用到病历草稿" }));
    expect(onConfirmAdopt).toHaveBeenCalledWith({
      sourceSessionId: "session-1",
      subjective: "头痛",
    });
  });

  it("does not duplicate the manual-charting fallback when note draft generation is unavailable", async () => {
    api.getClinicalScribeCapability.mockResolvedValue({
      state: "READY",
      material,
    });
    api.getClinicalScribeSession.mockResolvedValue({
      ...session,
      status: "STOPPED",
      storageState: "DELETED",
    });
    api.getClinicalScribeTranscript.mockResolvedValue({
      id: "transcript-1",
      sessionId: "session-1",
      encounterId: "encounter-1",
      version: 1,
      language: "zh-CN",
      spans: [
        {
          id: "span-1",
          startMs: 0,
          endMs: 800,
          originalText: "头痛",
          revisedText: "头痛",
          speaker: "PATIENT",
          speakerLabeledByClinician: true,
          asrConfidence: 0.9,
          uncertainty: "NONE",
          reviewStatus: "LABELED",
        },
      ],
    });
    api.generateClinicalScribeNoteDraft.mockRejectedValue(
      new Error("病历草稿生成不可用，请继续手工记录。"),
    );
    render(<ClinicalScribePanel encounterId="encounter-1" />);
    fireEvent.click(await screen.findByText("查看转写并标注说话人"));
    fireEvent.click(
      await screen.findByRole("button", { name: "生成病历草稿" }),
    );
    expect(
      await screen.findByText("病历草稿生成不可用，请继续手工记录。"),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/请继续手工记录。 请继续手工病历/),
    ).not.toBeInTheDocument();
  });

  it("reuses the same transcribe idempotency key when recovery is retried", async () => {
    api.getClinicalScribeCapability.mockResolvedValue({
      state: "READY",
      material,
    });
    api.getClinicalScribeSession.mockResolvedValue({
      ...session,
      status: "STOPPED",
      storageState: "DELETED",
    });
    api.transcribeClinicalScribeSession
      .mockRejectedValueOnce(new Error("语音转写超时，请继续手工记录。"))
      .mockResolvedValue({
        id: "transcript-1",
        sessionId: "session-1",
        encounterId: "encounter-1",
        version: 1,
        language: "zh-CN",
        spans: [],
      });
    api.generateClinicalScribeNoteDraft.mockResolvedValue({
      id: "draft-1",
      sessionId: "session-1",
      encounterId: "encounter-1",
      formalState: "DRAFT_AI_GENERATED",
      draftOnly: true,
      fields: [],
      version: 1,
      createdAt: "2026-09-15T02:00:00.000Z",
    });
    render(<ClinicalScribePanel encounterId="encounter-1" />);
    fireEvent.click(
      await screen.findByRole("button", { name: "生成转写并生成草稿" }),
    );
    expect(
      await screen.findByText("语音转写超时，请继续手工记录。"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "生成转写并生成草稿" }));
    await waitFor(() =>
      expect(api.transcribeClinicalScribeSession).toHaveBeenCalledTimes(2),
    );
    const firstKey =
      api.transcribeClinicalScribeSession.mock.calls[0]?.[0]?.idempotencyKey;
    const secondKey =
      api.transcribeClinicalScribeSession.mock.calls[1]?.[0]?.idempotencyKey;
    expect(firstKey).toBe("clinical-scribe-transcribe:session-1");
    expect(secondKey).toBe(firstKey);
  });

  it("reuses the same note-draft idempotency key when draft generation is retried", async () => {
    api.getClinicalScribeCapability.mockResolvedValue({
      state: "READY",
      material,
    });
    api.getClinicalScribeSession.mockResolvedValue({
      ...session,
      status: "STOPPED",
      storageState: "DELETED",
    });
    api.getClinicalScribeTranscript.mockResolvedValue({
      id: "transcript-1",
      sessionId: "session-1",
      encounterId: "encounter-1",
      version: 1,
      language: "zh-CN",
      spans: [
        {
          id: "span-1",
          startMs: 0,
          endMs: 800,
          originalText: "头痛",
          revisedText: "头痛",
          speaker: "PATIENT",
          speakerLabeledByClinician: true,
          asrConfidence: 0.9,
          uncertainty: "NONE",
          reviewStatus: "LABELED",
        },
      ],
    });
    api.generateClinicalScribeNoteDraft
      .mockRejectedValueOnce(new Error("病历草稿生成超时，请继续手工记录。"))
      .mockResolvedValue({
        id: "draft-1",
        sessionId: "session-1",
        encounterId: "encounter-1",
        formalState: "DRAFT_AI_GENERATED",
        draftOnly: true,
        fields: [
          {
            field: "CHIEF_COMPLAINT",
            text: "头痛",
            sourceSpanIds: ["span-1"],
            uncertaintyPreserved: true,
          },
        ],
        version: 1,
        createdAt: "2026-09-15T02:00:00.000Z",
      });
    render(<ClinicalScribePanel encounterId="encounter-1" />);
    fireEvent.click(await screen.findByText("查看转写并标注说话人"));
    fireEvent.click(
      await screen.findByRole("button", { name: "生成病历草稿" }),
    );
    expect(
      await screen.findByText("病历草稿生成超时，请继续手工记录。"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "生成病历草稿" }));
    await waitFor(() =>
      expect(api.generateClinicalScribeNoteDraft).toHaveBeenCalledTimes(2),
    );
    const firstKey =
      api.generateClinicalScribeNoteDraft.mock.calls[0]?.[0]?.idempotencyKey;
    const secondKey =
      api.generateClinicalScribeNoteDraft.mock.calls[1]?.[0]?.idempotencyKey;
    expect(firstKey).toBe("clinical-scribe-note-draft:session-1");
    expect(secondKey).toBe(firstKey);
  });

  it("reuses the same note-draft idempotency key after the panel remounts", async () => {
    api.getClinicalScribeCapability.mockResolvedValue({
      state: "READY",
      material,
    });
    api.getClinicalScribeSession.mockResolvedValue({
      ...session,
      status: "STOPPED",
      storageState: "DELETED",
    });
    api.getClinicalScribeTranscript.mockResolvedValue({
      id: "transcript-1",
      sessionId: "session-1",
      encounterId: "encounter-1",
      version: 1,
      language: "zh-CN",
      spans: [
        {
          id: "span-1",
          startMs: 0,
          endMs: 800,
          originalText: "头痛",
          revisedText: "头痛",
          speaker: "PATIENT",
          speakerLabeledByClinician: true,
          asrConfidence: 0.9,
          uncertainty: "NONE",
          reviewStatus: "LABELED",
        },
      ],
    });
    api.generateClinicalScribeNoteDraft.mockResolvedValue({
      id: "draft-1",
      sessionId: "session-1",
      encounterId: "encounter-1",
      formalState: "DRAFT_AI_GENERATED",
      draftOnly: true,
      fields: [],
      version: 1,
      createdAt: "2026-09-15T02:00:00.000Z",
    });
    const first = render(<ClinicalScribePanel encounterId="encounter-1" />);
    fireEvent.click(await screen.findByText("查看转写并标注说话人"));
    fireEvent.click(
      await screen.findByRole("button", { name: "生成病历草稿" }),
    );
    await waitFor(() =>
      expect(api.generateClinicalScribeNoteDraft).toHaveBeenCalledTimes(1),
    );
    const firstKey =
      api.generateClinicalScribeNoteDraft.mock.calls[0]?.[0]?.idempotencyKey;
    first.unmount();
    api.generateClinicalScribeNoteDraft.mockClear();
    render(<ClinicalScribePanel encounterId="encounter-1" />);
    fireEvent.click(await screen.findByText("查看转写并标注说话人"));
    fireEvent.click(
      await screen.findByRole("button", { name: "生成病历草稿" }),
    );
    await waitFor(() =>
      expect(api.generateClinicalScribeNoteDraft).toHaveBeenCalledTimes(1),
    );
    expect(
      api.generateClinicalScribeNoteDraft.mock.calls[0]?.[0]?.idempotencyKey,
    ).toBe(firstKey);
    expect(firstKey).toBe("clinical-scribe-note-draft:session-1");
  });

  it("shows a recording timer while the session is live", async () => {
    api.getClinicalScribeCapability.mockResolvedValue({
      state: "READY",
      material,
    });
    api.getClinicalScribeSession.mockResolvedValue(session);
    render(<ClinicalScribePanel encounterId="encounter-1" />);
    expect(await screen.findByRole("timer")).toHaveTextContent(/录音中 00:00/);
  });

  it("requires checking the current patient before recording starts", async () => {
    api.getClinicalScribeCapability.mockResolvedValue({
      state: "READY",
      material,
    });
    api.startClinicalScribeSession.mockResolvedValue(session);
    render(
      <ClinicalScribePanel
        encounterId="encounter-1"
        patientCheckLabel="张三 · MRN-7"
      />,
    );
    const start = await screen.findByRole("button", { name: "开始录音" });
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: "我已向上述主体展示并说明此版本文本，且已获得明确同意。",
      }),
    );
    expect(start).toBeDisabled();
    fireEvent.click(
      screen.getByRole("checkbox", { name: "已核对当前患者（张三 · MRN-7）" }),
    );
    expect(
      screen.getByRole("button", { name: "已完成告知，开始录音" }),
    ).toBeEnabled();
    fireEvent.click(
      screen.getByRole("button", { name: "已完成告知，开始录音" }),
    );
    await waitFor(() =>
      expect(api.startClinicalScribeSession).toHaveBeenCalled(),
    );
  });

  it("refetches a stopped session draft when the window is focused", async () => {
    api.getClinicalScribeCapability.mockResolvedValue({
      state: "READY",
      material,
    });
    api.getClinicalScribeSession.mockResolvedValueOnce(null);
    render(<ClinicalScribePanel encounterId="encounter-1" />);
    expect(await screen.findByText("○ 未开始")).toBeInTheDocument();

    api.getClinicalScribeSession.mockResolvedValue({
      ...session,
      status: "STOPPED",
    });
    api.getClinicalScribeNoteDraft.mockResolvedValue({
      id: "draft-phone",
      sessionId: "session-1",
      encounterId: "encounter-1",
      formalState: "DRAFT_AI_GENERATED",
      draftOnly: true,
      fields: [
        {
          field: "CHIEF_COMPLAINT",
          text: "手机端已生成草稿",
          sourceSpanIds: ["span-1"],
          uncertaintyPreserved: false,
        },
      ],
      version: 1,
      createdAt: "2026-09-15T00:00:00.000Z",
    });
    window.dispatchEvent(new Event("focus"));
    expect(
      await screen.findByText("主诉：手机端已生成草稿"),
    ).toBeInTheDocument();
  });
});
