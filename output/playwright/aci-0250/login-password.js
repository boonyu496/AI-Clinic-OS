async (page) => {
  const email = process.env.ACI250_EMAIL;
  const password = process.env.ACI250_PASSWORD;
  if (!email || !password) {
    throw new Error("ACI-0250 isolated credential environment is missing");
  }

  await page.getByRole("textbox", { name: "email address" }).fill(email);
  await page.getByRole("textbox", { name: "Password" }).fill(password);
  await page.getByRole("button", { name: "Login" }).click();
  await page.waitForLoadState("domcontentloaded");
}
