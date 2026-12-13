import { test, expect, Page } from "@playwright/test";
import fs from "node:fs";
const files = "../../docs/screens/";
function watch(page: Page) {
  const failures: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") failures.push(m.text());
  });
  page.on("pageerror", (e) => failures.push(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400) failures.push(r.url() + " " + r.status());
  });
  page.on("request", (r) => {
    if (!/^(http:\/\/127\.0\.0\.1:830[123]\/|data:|blob:)/.test(r.url()))
      failures.push(r.url());
  });
  return failures;
}
test("visual overview", async ({ page }) => {
  const failures = watch(page);
  await page.goto("/");
  await page.waitForTimeout(4500);
  await page.screenshot({ path: files + "overview.png", fullPage: true });
  expect(failures).toEqual([]);
  await expect(page.locator(".badge")).toHaveCount(12);
  await expect(page.locator("canvas")).toBeVisible();
  await page.locator('.lab button[title="Zoom in"]').click();
  await page.locator('.lab button[title="Reset camera"]').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: files + "mobile.png", fullPage: true });
  expect(failures).toEqual([]);
});
test("device workspaces", async ({ page }) => {
  const failures = watch(page);
  await page.goto("/");
  for (const id of ["A1", "A2", "A3", "B1", "B2", "B3", "C1", "C2", "C3"]) {
    await page
      .getByRole("button", { name: new RegExp("^" + id + " ") })
      .click();
    await expect(page.locator("h1")).toContainText(id);
    await expect(page.locator(".diagram")).toContainText("Trace");
    if (id === "A1") {
      await page.waitForTimeout(1200);
      await page.screenshot({ path: files + "workspace.png", fullPage: true });
      await page.getByText("Explode", { exact: true }).click();
      await page.locator(".parts").getByText("ESP32").click();
      await expect(page.locator(".equipment")).toContainText("Native C++17");
    }
    await page.getByText("CIVIC Edge", { exact: true }).click();
    await expect(page.locator(".equipment")).toContainText("Raspberry Pi");
    await page.getByText("CIVIC Console", { exact: true }).click();
    await expect(page.locator(".work")).toContainText("Fault controls");
    await page.getByText("Analysis", { exact: true }).click();
    await expect(page.locator(".drawer")).toContainText("PIRA trace");
    await page.getByText("CIVIC Node", { exact: true }).click();
    await page.locator("nav").getByText("Overview").click();
  }
  expect(failures).toEqual([]);
});
test("operator and persistence", async ({ page, request }) => {
  const failures = watch(page),
    pw = JSON.parse(
      fs.readFileSync("../../.test-browser/credentials.json", "utf8"),
    ).S3.operator;
  await page.goto("/systems/S3/devices/B2");
  await page.locator("nav").getByText("Sign in").click();
  await page.locator("input[type=password]").fill(pw);
  await page.locator("form button.primary").click();
  await expect(page.locator("nav")).toContainText("operator");
  await page.getByText("CIVIC Console", { exact: true }).click();
  const fault = page.locator(".faults button").filter({ hasText: "Darkness" });
  if ((await fault.getAttribute("aria-pressed")) === "false")
    await fault.click();
  await expect(fault).toHaveAttribute("aria-pressed", "true");
  await page.getByText("Preview", { exact: true }).click();
  await expect(page.locator(".drawer")).toContainText("Frozen preview");
  await page.getByText("Return to live").click();
  await page.getByText("Execute", { exact: true }).click();
  await expect(page.locator(".toast")).toContainText("queued");
  await expect(page.locator(".work")).toContainText("Verified");
  await page.reload();
  await expect(page.locator(".equipment")).toContainText("Illuminating");
  await page.getByText("CIVIC Console", { exact: true }).click();
  await page
    .locator(".faults button")
    .filter({ hasText: "Lamp fault" })
    .click();
  await expect(page.getByText("Execute", { exact: true })).toBeDisabled();
  await page
    .locator(".faults button")
    .filter({ hasText: "Lamp fault" })
    .click();
  await fault.click();
  const download = page.waitForEvent("download");
  await page.getByText("Export S3 logs").click();
  expect((await download).suggestedFilename()).toContain("S3");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(1600);
  await page.screenshot({ path: files + "device-mobile.png", fullPage: true });
  expect(failures).toEqual([]);
});
