import { expect, test } from "@playwright/test";

test("unconfigured staff login stays closed and does not mount the doctor workspace", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "员工登录暂不可用" }),
  ).toBeVisible();
  await expect(page.getByText("登录未配置")).toBeVisible();
  await expect(page.getByText("小诊所工作台")).toHaveCount(0);
  await expect(page.getByText("早上好，陈医生")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "直接接诊" })).toHaveCount(0);
});
