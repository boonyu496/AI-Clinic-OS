# Stage 01B Browser E2E Observations

- Validation target: `366b97badf2d821acd5caf4550b2743cbaf1b965`
- Browser: My Browser
- Application URL: `http://localhost:5173/`
- Initial page result: Doctor Web loaded and displayed `临床平台就绪`.
- Flow entered: `直接接诊` modal opened.
- Synthetic search input: name `张三`; phone `13800008821`.
- Patient Search result: failed in the browser UI.
- UI error: `测试临床资源不存在`.
- Error code shown: `CLINICAL_RESOURCE_NOT_FOUND`.
- Correlation ID shown in browser UI: `dcd34d9b-8344-4ffd-ab54-f565b39a5cd`.
- Immediate implication: Browser transport and frontend request/response error display are functioning; the vertical flow is blocked at the backend/local test clinical resource lookup. Further flow steps have not been executed.

This evidence is newly created for Stage 01B and does not replace Stage 01A evidence.

A second Patient Search used the local test gateway's documented synthetic matching name `测试患者`. It again failed in the browser UI with `CLINICAL_RESOURCE_NOT_FOUND`, confirming that the failure is reproducible with a matching synthetic search criterion. The correlation ID shown for the second attempt was `882eb5cf-a88f-4254-a59b-958ba90bf99c`.

The reproduced result means the evidence cannot progress to Patient Confirm, Encounter, Doctor Workspace, Note Draft, Diagnosis Draft, Prescription Draft, or Refresh Restore without changing the validation runtime. No code or test logic has been changed.

After the Integration runtime scope was aligned to the Doctor Web defaults (`tenant-local` and `clinic-local`), Patient Search for `测试患者` succeeded. The browser rendered one candidate, `测试患者（合成数据）`, with patient number `patient-test`, and required an explicit `确认并接诊` action.

The explicit confirmation action succeeded. The browser then rendered `Encounter/encounter-test`, the Doctor Workspace, and the patient safety header. The observed workspace correctly identified the data as synthetic, showed working drafts rather than formal records, and kept formal diagnosis confirmation, prescription signing, formal note signing, billing, dispensing, and encounter completion blocked or pending.

This establishes successful Browser E2E evidence for Patient Search, Patient Confirm, Encounter creation/selection, and Doctor Workspace rendering on the approved validation runtime.

The Doctor Workspace explicitly maintained the intended boundary: manual documentation is a draft-only feature; formal note signing, diagnosis confirmation, prescription signing, dispensing, billing, and encounter completion are unavailable or blocked. The browser exposed four manual note draft fields (subjective/history, objective examination, assessment, and plan) and a draft-save action. This confirms the UI does not present formal medical acts as available in this validation environment.

A synthetic subjective note value was entered. The workspace immediately labeled the manual note as having unsaved changes, while retaining the `仅草稿 · 医生签署未启用` boundary. Scrolling exposed the diagnosis draft editor and its save action, as well as a distinct disabled formal diagnosis confirmation gate. This provides browser evidence that draft entry and formal confirmation are separately represented.

The synthetic diagnosis draft `合成验证诊断草稿` was saved successfully. The browser showed `草稿已保存` / `Diagnosis — Draft saved`, assigned draft version `1`, and stated that future saves perform version validation to avoid silent overwrite. The separate `Confirm Diagnosis` control remained unavailable under the formal confirmation gate. This confirms that saving a working diagnosis draft does not create a confirmed diagnosis.

The prescription working-draft editor was reached. A synthetic medication name and a dose of `1` were entered. The UI exposed required unit and frequency selectors plus a `保存处方草稿并运行结构检查` action, while the formal `Sign Prescription` path remained separately blocked. This evidence confirms the Browser can reach and edit the prescription-draft workflow without presenting it as a signed prescription.

The prescription-draft form was completed with the minimum synthetic structural fields: medication name `合成验证药品`, dose `1`, unit `mg`, and frequency `每日一次`. The UI continued to label the record as a draft, exposed deterministic safety-check messaging, and kept the formal signing path unavailable. The next browser action is the draft-save-and-structure-check operation only; no prescription signing, dispensing, inventory, billing, or formal clinical act will be attempted.

The first prescription-draft save attempt was correctly rejected with a visible `VALIDATION_ERROR` and correlation ID `d8092f91-0d5e-4f27-882a-4699f3a84be4`. The browser message stated that a medication code and coding system must either both be populated or both be empty. This is an expected validation outcome caused by the synthetic input having been placed in the medication-code field rather than the medication-name field; it is not treated as a successful save and is preserved as failure evidence.

Immediately after the preserved prescription validation failure, a browser scroll request failed with `My Browser extension error: HTTP 504: Browser extension did not respond in time`. A follow-up browser state read returned the same HTTP 504. This reproduces the Stage 01A/earlier browser-environment blocker during the Stage 01B run. The error occurred at the browser-extension control layer after the application had already rendered and executed multiple E2E steps; it is not evidence of a Doctor Web or Integration API response failure.

Three consecutive subsequent My Browser control operations failed with the same extension-layer HTTP 504 timeout. During that interval, direct local checks still found the Integration API listening on `127.0.0.1:3001` with readiness reporting `clinicalPlatform: ok`, and Doctor Web responding on `127.0.0.1:5173` with HTTP 200. This separates the present blocker from an application process outage: the available evidence supports **browser-extension environment failure**, not a Doctor Web frontend failure or Integration API availability failure.
