import { expect, test } from "@playwright/test";

const liveEnabled = process.env.ACI0154_BROWSER_E2E === "true";
const username =
  process.env.ACI0154_OIDC_USERNAME ?? "synthetic-doctor@ai-clinic.local";
const password = process.env.ACI0154_OIDC_PASSWORD;
const tenantId = process.env.ACI0154_TENANT_ID ?? "tenant-lab";
const clinicId = process.env.ACI0154_CLINIC_ID ?? "clinic-lab";

test.describe("synthetic staff login", () => {
  test.skip(
    !liveEnabled,
    "Set ACI0154_BROWSER_E2E=true after bootstrapping the synthetic lab.",
  );

  test("employee login mounts the doctor workspace without patient data", async ({
    page,
  }) => {
    test.skip(
      !password,
      "Set ACI0154_OIDC_PASSWORD from the synthetic lab secret store.",
    );
    let sessionAuthorization: string | undefined;
    page.on("request", (request) => {
      if (request.url().includes("/v1/staff-identity/sessions")) {
        sessionAuthorization = request.headers().authorization;
      }
    });

    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "登录 Doctor Web" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "使用员工账号登录" }).click();

    await page
      .locator('input[name="login"], input#login')
      .first()
      .fill(username);
    await page
      .locator('input[name="password"], input[type="password"]')
      .first()
      .fill(password!);
    await page.locator('button[type="submit"]').first().click();

    await expect(page.getByText("小诊所工作台")).toBeVisible();
    await expect(page.getByText("Daily Command Center")).toBeVisible();
    await expect(page.getByRole("button", { name: "直接接诊" })).toBeVisible();
    await expect(page.getByRole("button", { name: /退出/ })).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "员工登录暂不可用" }),
    ).toHaveCount(0);

    expect(sessionAuthorization).toMatch(/^Bearer /);
    const shellResponse = await page.request.get("/api/v1/workspaces/doctor", {
      headers: {
        Accept: "application/json",
        authorization: sessionAuthorization ?? "",
        "x-tenant-id": tenantId,
        "x-clinic-id": clinicId,
      },
    });
    expect(shellResponse.ok()).toBeTruthy();
    const payload = (await shellResponse.json()) as {
      data?: {
        shell?: {
          workspaceId?: string;
          status?: string;
          businessPagesReady?: boolean;
          containsPatientData?: boolean;
          sourceOfTruth?: string;
        };
      };
    };
    expect(payload.data?.shell).toEqual(
      expect.objectContaining({
        workspaceId: "doctor",
        status: "PROTECTED_SHELL",
        businessPagesReady: false,
        containsPatientData: false,
        sourceOfTruth: "NOT_SYSTEM_OF_RECORD",
      }),
    );
  });

  test("identity provider denial does not mount the doctor workspace", async ({
    page,
  }) => {
    await page.goto("/auth/callback?error=access_denied");
    await expect(
      page.getByRole("heading", { name: "未进入诊疗工作台" }),
    ).toBeVisible();
    await expect(page.getByText("小诊所工作台")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "直接接诊" })).toHaveCount(0);
  });
});
