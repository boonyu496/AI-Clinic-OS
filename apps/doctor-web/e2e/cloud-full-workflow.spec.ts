import { expect, test, type Page } from "@playwright/test";

const targetUrl =
  process.env.E2E_TARGET_URL || "https://clinic-preview.boonai.cn";
const doctorEmail =
  process.env.CLOUD_DOCTOR_EMAIL || "synthetic-doctor@ai-clinic.local";
const doctorPassword = process.env.CLOUD_DOCTOR_PASSWORD;

async function loginAsDoctor(page: Page): Promise<void> {
  await page.goto(targetUrl);
  const staffLoginButton = page.getByRole("button", {
    name: /员工安全登录|使用员工账号登录|使用 OIDC 登录/,
  });
  await expect(staffLoginButton).toBeVisible({ timeout: 10_000 });
  await staffLoginButton.click();

  const dexLoginInput = page
    .locator(
      'input[name="login"], input#login, input[type="email"], input[name="email"]',
    )
    .first();
  await expect(dexLoginInput).toBeVisible({ timeout: 15_000 });
  await dexLoginInput.fill(doctorEmail);
  await page
    .locator('input[name="password"], input[type="password"]')
    .first()
    .fill(doctorPassword!);
  await page
    .locator('button[type="submit"], button:has-text("Login")')
    .first()
    .click();
  await expect(page.getByText("小诊所工作台")).toBeVisible({
    timeout: 20_000,
  });
}

test.describe("Cloud Live Clinic Full E2E Workflow", () => {
  test("complete synthetic clinical encounter lifecycle on cloud test station", async ({
    page,
  }, testInfo) => {
    test.setTimeout(180_000);
    test.skip(
      !doctorPassword,
      "Set CLOUD_DOCTOR_PASSWORD from the operator secret store before authenticated cloud E2E.",
    );

    // 1. 打开首页并完成 Dex OIDC 员工登录
    await loginAsDoctor(page);

    // 2. 验证进入诊所工作台与今日任务板（Today Board）
    await expect(page.getByRole("heading", { name: /早上好/ })).toBeVisible();
    await expect(page.getByText("待接诊", { exact: true })).toBeVisible();
    await expect(page.getByText("待签病历", { exact: true })).toBeVisible();

    // 3. 执行直接快速接诊（Quick Visit）
    const quickVisitBtn = page
      .getByRole("button", { name: /直接接诊/ })
      .first();
    await expect(quickVisitBtn).toBeVisible();
    await quickVisitBtn.click();

    // 校验直接接诊弹窗
    const dialog = page.getByRole("dialog", { name: /直接接诊/ });
    await expect(dialog).toBeVisible();

    const runMarker = `aci0180-${Date.now()}`;
    const uniquePatientName = `合成患者-${runMarker}`;
    await dialog.locator('input[name="name"]').fill(uniquePatientName);
    await dialog.getByRole("button", { name: "搜索历史患者" }).click();

    // 创建新患者并进入接诊
    const createPatientBtn = dialog.getByRole("button", {
      name: /创建新患者并接诊|以上均不是/,
    });
    await expect(createPatientBtn).toBeVisible({ timeout: 10_000 });
    const patientResponsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname.endsWith("/v1/patients") &&
        response.request().method() === "POST",
    );
    const encounterResponsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname.endsWith("/v1/encounters") &&
        response.request().method() === "POST",
    );
    await createPatientBtn.click();
    const patientResponse = await patientResponsePromise;
    expect(patientResponse.ok()).toBeTruthy();
    const patientPayload = (await patientResponse.json()) as {
      data?: { patient?: { id?: string } };
    };
    const patientId = patientPayload.data?.patient?.id;
    if (!patientId)
      throw new Error("Cloud E2E patient creation returned no id.");
    const encounterResponse = await encounterResponsePromise;
    expect(encounterResponse.ok()).toBeTruthy();
    const encounterPayload = (await encounterResponse.json()) as {
      data?: { encounter?: { id?: string } };
    };
    const encounterId = encounterPayload.data?.encounter?.id;
    if (!encounterId)
      throw new Error("Cloud E2E encounter creation returned no id.");

    // 建档成功后直接进入接诊工作区，不再经过成功弹层
    await expect(
      page.getByRole("heading", { name: "当前接诊病历" }),
    ).toBeVisible({ timeout: 10_000 });
    await expect(
      page.getByText(/身份确认记录：已记录（本接诊）/),
    ).toBeVisible();

    // 验证右下角诊疗流程任务行初始化状态
    await expect(page.getByText("患者身份确认", { exact: true })).toBeVisible();
    await expect(page.getByText("接诊已开始", { exact: true })).toBeVisible();
    await expect(page.getByText("诊断确认", { exact: true })).toBeVisible();

    // 5. 病历编写与正式确认
    const complaintInput = page.getByLabel("主诉与现病史");
    await expect(complaintInput).toBeVisible({ timeout: 5000 });
    await complaintInput.fill("咽痛伴低热1天，吞咽时明显加重。");

    const examInput = page.getByLabel("客观检查");
    await expect(examInput).toBeVisible();
    await examInput.fill("咽部充血，扁桃体未见脓苔。");

    const saveNoteBtn = page.getByRole("button", { name: "保存病历草稿" });
    await expect(saveNoteBtn).toBeEnabled({ timeout: 5000 });
    await saveNoteBtn.click();

    // 保存后确认正式病历
    const confirmNoteBtn = page.getByRole("button", { name: "确认正式病历" });
    await expect(confirmNoteBtn).toBeVisible({ timeout: 5000 });
    await confirmNoteBtn.click();

    // 断言正式病历确认成功
    await expect(
      page.getByRole("heading", { name: "医生草稿（已确认）" }),
    ).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("已医生确认（正式病历）")).toBeVisible();

    // 5.1 临床诊断录入与医生显式签署确认（FHIR Condition 写入与任务行点亮）
    const confirmDiagBtn = page.getByRole("button", {
      name: "确认签署当前诊断",
    });
    await expect(confirmDiagBtn).toBeVisible();
    page.once("dialog", (confirmation) => confirmation.accept());
    await confirmDiagBtn.click();
    await expect(page.getByText("已记录本接诊确认诊断")).toBeVisible({
      timeout: 10_000,
    });

    await page.getByRole("button", { name: /^处方签署/ }).click();

    // 6. 处方录入：从本诊所目录检索，不手填英文内部编码。
    // 云上目录若无带 clinicalCode 的条目，保存会失败关闭，不能再填 PARACETAMOL。
    const catalogSearch = page.getByLabel("检索本诊所药品目录");
    await expect(catalogSearch).toBeVisible();
    await catalogSearch.fill("对乙酰氨基酚");
    const catalogOption = page.getByRole("option").first();
    await expect(catalogOption).toBeVisible({ timeout: 10_000 });
    await catalogOption.click();
    await page.getByLabel("单次剂量").fill("500");
    await page.getByLabel("剂量单位").selectOption("mg");
    await page.getByLabel("给药途径").selectOption("oral");
    await page.getByLabel("频次").selectOption("tid");
    await page.getByLabel("疗程（日）").fill("3");
    await page.getByLabel("总量").fill("12");
    await page.getByLabel("发药单位").selectOption("tablet");

    const saveRxBtn = page.getByRole("button", { name: "保存处方草稿" });
    await expect(saveRxBtn).toBeEnabled();
    await saveRxBtn.click();

    const evaluateRxBtn = page.getByRole("button", { name: "运行安全检查" });
    await expect(evaluateRxBtn).toBeEnabled();
    await evaluateRxBtn.click();
    await expect(
      page.getByText(/核心安全规则已覆盖|安全检查未完成/),
    ).toBeVisible({
      timeout: 10_000,
    });

    await page
      .getByLabel(/已知晓检查未完成/)
      .fill("合成测试：医生已核对规则覆盖与说明书剂量。");
    const signRxBtn = page.getByRole("button", { name: "签署正式处方" });
    await expect(signRxBtn).toBeEnabled();
    await signRxBtn.click();
    await expect(page.getByText(/已签署正式处方/)).toBeVisible({
      timeout: 10_000,
    });

    // 6.1 独立发药核验与 ERP 库存扣减
    await page.getByLabel("核验患者标识").fill(patientId);
    const mapped = page.getByText(/已映射 ERP 商品/);
    const unmapped = page.getByText(/尚未建立本诊所 ERP 商品映射/);
    await expect(mapped.or(unmapped)).toBeVisible({ timeout: 10_000 });
    if (await unmapped.isVisible()) {
      await expect(
        page.getByRole("button", { name: "确认发药核验" }),
      ).toBeDisabled();
      throw new Error(
        "Cloud E2E stopped: catalog item has no ACTIVE clinical-ERP mapping. Clinic admin must confirm the mapping; typing ACI0146-SYNTH-DRUG is no longer a valid path.",
      );
    }
    const fefoReady = page.getByText(/推荐批次/);
    const fefoBlocked = page.getByRole("alert");
    await expect(fefoReady.or(fefoBlocked)).toBeVisible({ timeout: 15_000 });
    if (await fefoBlocked.isVisible()) {
      throw new Error(
        `Cloud E2E stopped: FEFO preview blocked. ${await fefoBlocked.textContent()} Batch/expiry/qty typing is no longer a valid path.`,
      );
    }
    await expect(page.getByLabel("请发数量")).toHaveCount(0);
    await expect(page.getByLabel("核验批次")).toHaveCount(0);
    await page
      .getByLabel("我已二次核对患者、药品、批次、效期和实发数量")
      .check();
    const verifyDispenseBtn = page.getByRole("button", {
      name: "确认发药核验",
    });
    await expect(verifyDispenseBtn).toBeEnabled();
    await verifyDispenseBtn.click();
    await expect(page.getByText(/发药核验已完成/)).toBeVisible({
      timeout: 10_000,
    });
    await page
      .getByLabel("我确认写入 ERP 库存事务，而不是把核验当作扣库")
      .check();
    const postStockBtn = page.getByRole("button", { name: "确认库存扣减" });
    await expect(postStockBtn).toBeEnabled();
    const stockResponsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname.endsWith(
          `/v1/encounters/${encounterId}/stock-postings`,
        ) && response.request().method() === "POST",
    );
    await postStockBtn.click();
    const stockResponse = await stockResponsePromise;
    expect(stockResponse.ok()).toBeTruthy();
    const stockPayload = (await stockResponse.json()) as {
      data?: { posting?: { id?: string; erpDocumentId?: string } };
    };
    const stockPostingId = stockPayload.data?.posting?.id;
    if (!stockPostingId)
      throw new Error("Cloud E2E stock posting returned no durable id.");
    await expect(page.getByText(/库存状态：POSTED/)).toBeVisible({
      timeout: 15_000,
    });

    // 7. 真实收费创建、过账与全额现金结清
    await page.getByRole("button", { name: /^收费/ }).click();
    await page.getByRole("button", { name: "办理接诊收费 / 查看单据" }).click();
    await expect(page.getByText("经营收费来源已就绪")).toBeVisible();
    const createChargeBtn = page.getByRole("button", { name: "创建收费单" });
    await expect(createChargeBtn).toBeEnabled({ timeout: 15_000 });
    const chargeResponsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname.endsWith("/v1/billing/charges") &&
        response.request().method() === "POST",
    );
    await createChargeBtn.click();
    const chargeResponse = await chargeResponsePromise;
    expect(chargeResponse.ok()).toBeTruthy();
    const chargePayload = (await chargeResponse.json()) as {
      data?: { charge?: { id?: string } };
    };
    const chargeId = chargePayload.data?.charge?.id;
    if (!chargeId)
      throw new Error("Cloud E2E billing charge returned no durable id.");
    const postChargeBtn = page.getByRole("button", { name: "过账收费单" });
    await expect(postChargeBtn).toBeEnabled();
    await postChargeBtn.click();
    const payInFullBtn = page.getByRole("button", { name: /全额现金结清/ });
    await expect(payInFullBtn).toBeEnabled();
    await payInFullBtn.click();
    await expect(page.getByText("本接诊收费已结清")).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText("发药已核验，ERP 库存已扣减")).toBeVisible();

    // 8. 显式接诊完成（Encounter Complete）
    await page.getByRole("button", { name: /^完成就诊/ }).click();
    const completeBtn = page.getByRole("button", { name: "完成接诊" });
    await expect(completeBtn).toBeEnabled();
    page.once("dialog", (confirmation) => confirmation.accept());
    await completeBtn.click();
    await expect(page.getByText(/已由医生显式完成/)).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText("接诊完成", { exact: true })).toBeVisible();

    await testInfo.attach("aci0180-reconciliation-key.json", {
      body: JSON.stringify(
        {
          runMarker,
          patientId,
          encounterId,
          stockPostingId,
          erpDocumentId: stockPayload.data?.posting?.erpDocumentId ?? null,
          chargeId,
          completedAt: new Date().toISOString(),
        },
        null,
        2,
      ),
      contentType: "application/json",
    });

    // 9. 截图存证
    await page.screenshot({
      path: "test-results/cloud-full-workflow-evidence.png",
      fullPage: true,
    });
  });

  test("unauthorized callback denies entry to doctor workspace", async ({
    page,
  }) => {
    await page.goto(`${targetUrl}/auth/callback?error=access_denied`);
    await expect(
      page.getByRole("heading", { name: "未进入诊疗工作台" }),
    ).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("小诊所工作台")).toHaveCount(0);
  });

  test("font scale control updates user preference display", async ({
    page,
  }) => {
    test.skip(
      !doctorPassword,
      "Set CLOUD_DOCTOR_PASSWORD from the operator secret store before authenticated cloud E2E.",
    );
    await loginAsDoctor(page);

    const largeFontRadio = page.getByRole("radio", { name: /大号 19/ });
    await expect(largeFontRadio).toBeVisible({ timeout: 10_000 });
    await largeFontRadio.click();
    await expect(page.getByText("当前：大号 19px")).toBeVisible();
  });
});
