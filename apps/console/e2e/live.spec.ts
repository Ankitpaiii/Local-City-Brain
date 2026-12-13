import { test, expect } from "@playwright/test";
import fs from "node:fs";
test("live launcher, no external access and native model picking", async ({
  page,
  request,
}) => {
  test.skip(!process.env.CIVIC_LIVE, "Requires normal workspace launcher");
  const urls = JSON.parse(fs.readFileSync("../../.run/ports.json", "utf8"));
  for (const [z, url] of Object.entries(urls)) {
    const health = await (await request.get(url + "/api/v1/health")).json();
    expect(health.zone).toBe(z);
    expect(health.tick).toBeGreaterThan(0);
  }
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (!Object.values(urls).includes(new URL(url).origin)) {
      errors.push(url);
      return route.abort();
    }
    return route.continue();
  });
  await page.goto(urls.S1);
  await expect(page.locator(".badge")).toHaveCount(12);
  await page.waitForTimeout(1400);
  const canvas = page.locator(".lab canvas");
  const rect = (await canvas.boundingBox())!;
  await canvas.click({
    position: { x: rect.width * 0.09, y: 54 + (rect.height - 137) / 6 },
  });
  await expect(page.locator("h1")).toContainText("A1 Drainage");
  await expect(page.locator(".diagram")).toContainText("Trace");
  await page.reload();
  await expect(page.locator("h1")).toContainText("A1 Drainage");
  expect(errors).toEqual([]);
});
