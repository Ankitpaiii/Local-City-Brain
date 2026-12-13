import { test, expect } from "@playwright/test";
import fs from "node:fs";
test("Rainfall appears in latency without suppressing the heartbeat", async ({
  page,
  context,
}) => {
  const monitor = await context.newPage();
  await monitor.goto("/latency/S1/A1");
  await page.goto("/systems/S1/devices/A1");
  await page
    .locator("nav .bottom")
    .getByText("Sign in", { exact: true })
    .click();
  await page
    .locator("form input[type=password]")
    .fill(
      JSON.parse(
        fs.readFileSync("../../.test-browser/credentials.json", "utf8"),
      ).S1.operator,
    );
  await page.locator("form button.primary").click();
  await expect(page.locator("nav .bottom")).toContainText("operator");
  await page
    .getByRole("button", { name: "CIVIC Console", exact: true })
    .click();
  const rain = page.locator(".faults button").filter({ hasText: "Rainfall" });
  await expect(rain).toHaveAttribute("aria-pressed", "false");
  try {
    await rain.click();
    await expect(monitor.locator(".txNotice")).toContainText("Rainfall");
    await expect(monitor.locator(".txEvents")).toContainText(
      "Rainfall enabled",
    );
    await expect(monitor.locator(".latency")).toContainText("3 / 3");
    await expect(monitor.locator(".phaseGrid>div").nth(1)).toContainText("ms", {
      timeout: 12000,
    });
  } finally {
    if ((await rain.getAttribute("aria-pressed")) === "true")
      await rain.click();
  }
  await expect(monitor.locator(".txEvents")).toContainText("Rainfall cleared");
  await expect(monitor.locator(".phaseGrid>div").last()).toContainText("ms");
  await monitor.locator(".ledger summary").click();
  await expect(
    monitor.locator(".ledger .scroll tbody tr").first(),
  ).toBeVisible();
  await monitor.locator(".ledger summary").click();
  await monitor.screenshot({
    path: "../../.test-browser/rain-comparison.png",
    fullPage: true,
  });
});
