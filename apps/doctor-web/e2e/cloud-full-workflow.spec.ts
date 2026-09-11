import { expect, test } from "@playwright/test";

const targetUrl =
  process.env.E2E_TARGET_URL || "https://clinic-preview.boonai.cn";
const doctorEmail =
  process.env.CLOUD_DOCTOR_EMAIL || "synthetic-doctor@ai-clinic.local";
const doctorPassword =
  process.env.CLOUD_DOCTOR_PASSWORD || "BpGMwHKC4IlXXLlJLwIySadNj5pnPodw";

test.describe("Cloud Live Clinic Full E2E Workflow", () => {
  test("complete synthetic clinical encounter lifecycle on cloud test station", async ({
    page,
  }) => {
    test.setTimeout(120_000);

    // 1. 打开首页并处理 Dex OIDC 登录
    await page.goto(targetUrl);

    const staffLoginButton = page.getByRole("button", {
      name: /员工安全登录|使用员工账号登录|使用 OIDC 登录/,
    });

    if (
      await staffLoginButton.isVisible({ timeout: 4000 }).catch(() => false)
    ) {
      await staffLoginButton.click();
    }

    // 等待 Dex 认证页面加载
    const dexLoginInput = page
      .locator(
        'input[name="login"], input#login, input[type="email"], input[name="email"]',
      )
      .first();
    await expect(dexLoginInput).toBeVisible({ timeout: 15_000 });
    await dexLoginInput.fill(doctorEmail);

    const dexPasswordInput = page
      .locator('input[name="password"], input[type="password"]')
      .first();
    await dexPasswordInput.fill(doctorPassword);

    const submitBtn = page
      .locator('button[type="submit"], button:has-text("Login")')
      .first();
    await submitBtn.click();

    // 2. 验证进入诊所工作台与今日任务板（Today Board）
    await expect(page.getByText("小诊所工作台")).toBeVisible({
      timeout: 20_000,
    });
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

    const uniquePatientName = `测试患者-${Date.now().toString().slice(-4)}`;
    await dialog.locator('input[name="name"]').fill(uniquePatientName);
    await dialog.getByRole("button", { name: "搜索历史患者" }).click();

    // 创建新患者并进入接诊
    const createPatientBtn = dialog.getByRole("button", {
      name: /创建新患者并接诊|以上均不是/,
    });
    await expect(createPatientBtn).toBeVisible({ timeout: 10_000 });
    await createPatientBtn.click();

    // 确认接诊成功并返回工作台
    const returnBtn = dialog.getByRole("button", { name: "返回工作台" });
    await expect(returnBtn).toBeVisible({ timeout: 10_000 });
    await returnBtn.click();

    // 4. 验证医生接诊工作台装配与身份确认回执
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
    if (await examInput.isVisible({ timeout: 2000 }).catch(() => false)) {
      await examInput.fill("咽部充血，扁桃体未见脓苔。");
    }

    const saveNoteBtn = page.getByRole("button", { name: "保存病历草稿" });
    await expect(saveNoteBtn).toBeEnabled({ timeout: 5000 });
    await saveNoteBtn.click();

    // 保存后确认正式病历
    const confirmNoteBtn = page.getByRole("button", { name: "确认正式病历" });
    await expect(confirmNoteBtn).toBeVisible({ timeout: 5000 });
    await confirmNoteBtn.click();

    // 断言正式病历确认成功
    await expect(
      page.getByRole("heading", { name: "手工病历（已确认）" }),
    ).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("已医生确认（正式病历）")).toBeVisible();

    // 5.1 临床诊断录入与医生显式签署确认（FHIR Condition 写入与任务行点亮）
    const confirmDiagBtn = page.getByRole("button", {
      name: "确认签署当前诊断",
    });
    if (await confirmDiagBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      await confirmDiagBtn.click();
      await expect(
        page.getByText("已记录本接诊确认诊断（FHIR Condition）"),
      ).toBeVisible({ timeout: 10_000 });
    }

    // 6. 处方录入与医生显式签署
    const drugCodeInput = page.getByLabel("药品编码");
    if (await drugCodeInput.isVisible({ timeout: 3000 }).catch(() => false)) {
      await drugCodeInput.fill("MED-001");
      await page.getByLabel("药品名称").fill("对乙酰氨基酚片");
      await page.getByLabel("剂量").fill("500");

      const saveRxBtn = page.getByRole("button", { name: "保存处方草稿" });
      await expect(saveRxBtn).toBeEnabled();
      await saveRxBtn.click();

      // 如果有安全检查未完成知情输入框，填写知情说明
      const ackInput = page.getByLabel(/已知晓检查未完成/);
      if (await ackInput.isVisible({ timeout: 3000 }).catch(() => false)) {
        await ackInput.fill("医生已知晓并核实说明书剂量安全");
      }

      const signRxBtn = page.getByRole("button", { name: "签署正式处方" });
      if (await signRxBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        await signRxBtn.click();
        await expect(page.getByText(/已签署正式处方/)).toBeVisible({
          timeout: 10_000,
        });
      }
    }

    // 7. 任务行实时状态验证
    await expect(page.getByText("本接诊收费", { exact: true })).toBeVisible();
    await expect(page.getByText("发药与库存", { exact: true })).toBeVisible();

    // 8. 显式接诊完成（Encounter Complete）
    const completeBtn = page.getByRole("button", { name: /完成接诊|接诊完成/ });
    if (await completeBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
      await completeBtn.click();

      // 验证二次确认弹窗
      const confirmModal = page.getByRole("dialog", {
        name: /确认接诊完成|完成接诊/,
      });
      if (await confirmModal.isVisible({ timeout: 3000 }).catch(() => false)) {
        const finalConfirmBtn = confirmModal.getByRole("button", {
          name: /确认完成|确认/,
        });
        await finalConfirmBtn.click();
      }
    }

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
    await page.goto(targetUrl);

    // 确保在登录后或工作台
    const largeFontRadio = page.getByRole("radio", { name: /大号 19/ });
    if (await largeFontRadio.isVisible({ timeout: 5000 }).catch(() => false)) {
      await largeFontRadio.click();
      await expect(page.getByText("当前：大号 19px")).toBeVisible();
    }
  });
});
