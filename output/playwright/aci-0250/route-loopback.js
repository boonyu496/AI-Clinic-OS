async (page) => {
  const context = page.context();
  await context.clearCookies();
  await context.unroute("https://clinic.boonai.cn/**");
  await context.route("https://clinic.boonai.cn/**", async (route) => {
    const original = route.request().url();
    const suffix = original.slice("https://clinic.boonai.cn".length);
    const headers = {
      ...route.request().headers(),
      host: "clinic.boonai.cn",
    };
    const response = await route.fetch({
      url: `http://127.0.0.1:8080${suffix}`,
      headers,
      maxRedirects: 0,
    });
    await route.fulfill({ response });
  });

  await page.goto("https://clinic.boonai.cn/");
  await page.waitForLoadState("domcontentloaded");
}
