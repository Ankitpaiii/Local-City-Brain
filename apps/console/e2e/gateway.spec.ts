import { test, expect } from "@playwright/test";
import fs from "node:fs";
test.skip(
  !process.env.CIVIC_GATEWAY_TEST,
  "Only run against the disposable .test-gateway lab",
);
test("Velxio fails G3, console follows B1 through G4 and restores G3", async ({
  page,
  context,
}) => {
  const secret = JSON.parse(
    fs.readFileSync("../../.test-gateway/credentials.json", "utf8"),
  ).S3.operator;
  const editor = await context.newPage();
  await editor.goto("http://127.0.0.1:5178/editor?civic=cascade&device=B1", {
    waitUntil: "domcontentloaded",
  });
  await page.goto("http://127.0.0.1:9203/latency/S3/B1");
  const panel = page.locator(".journey");
  const vx = editor.locator("#civic-route");
  await expect(panel).toContainText("G3");
  await page
    .getByText(/S3 . Guest/)
    .first()
    .click();
  await page.locator("form input[type=password]").fill(secret);
  await page.locator("form button.primary").click();
  await expect(vx).toContainText("G3 RX verified", { timeout: 45000 });
  await editor.locator("#civic-controls form input").fill(secret);
  await editor.locator("#civic-controls form button").click();
  await vx.getByText("Fail G3").click();
  try {
    await expect(vx).toContainText("G4 RX verified");
    await expect(panel).toContainText("G4");
    await expect(panel.locator(".pathStrip")).toContainText("G4");
    await expect(panel.locator(".pathStrip")).toContainText("ACK");
    await panel.locator("summary").click();
    await panel.screenshot({ path: "../../.test-gateway/journey.png" });
    console.log(await panel.innerText());
  } finally {
    await panel.getByText("Restore G3").click();
  }
  await expect(vx).toContainText("G3 RX verified");
  await expect(panel.locator(".pathStrip")).toContainText("G3");
});
