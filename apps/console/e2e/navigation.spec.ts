import { test, expect } from "@playwright/test";
import fs from "node:fs";
const password = (z: string) =>
  JSON.parse(fs.readFileSync("../../.test-browser/credentials.json", "utf8"))[z]
    .admin;
test("navigation, graph, replay and configuration", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto("/");
  const nav = (name: string) =>
    page.locator("nav").getByText(name, { exact: true }).click();
  await nav("Dependency Map");
  await expect(page.locator(".dm-n.device")).toHaveCount(12);
  await expect(page.locator(".dm-n.outcome")).toHaveCount(12);
  await page.waitForTimeout(1000);
  await page.screenshot({ path: "../../docs/screens/map.png", fullPage: true });
  await page.locator('.dm-n[data-id="A2"]').click();
  await expect(page.locator(".dm-panel")).toContainText("Blast radius");
  await page.getByRole("tab", { name: "What-if" }).click();
  await page.getByText("Grid collapse in rain").click();
  await expect(page.locator(".dm-panel")).toContainText("city services lost");
  await page.getByRole("tab", { name: "Live" }).click();
  await nav("Devices");
  await expect(page.locator(".grid .badge")).toHaveCount(12);
  await nav("Events");
  await page.getByText("Replay", { exact: true }).click();
  await page.getByText("Back to live").click();
  await nav("Settings");
  await page.locator("form select").selectOption("admin");
  await page.locator("form input").fill(password("S1"));
  await page.locator("form button.primary").click();
  await expect(page.locator("nav")).toContainText("admin");
  await nav("Scenarios");
  await page.getByText("pause", { exact: true }).click();
  await expect(page.locator(".sim")).toContainText("Paused");
  await page.getByText("step", { exact: true }).click();
  await page.getByText("play", { exact: true }).click();
  await expect(page.locator(".sim")).not.toContainText("Paused");
  await nav("Observability");
  await expect(page.locator("main")).toContainText("p95");
  await nav("Overview");
  await page.getByRole("button", { name: "A1 Drainage" }).click();
  await page.getByText("CIVIC Console", { exact: true }).click();
  await page.getByText("Validate", { exact: true }).click();
  await expect(page.locator(".toast")).toContainText("Policy valid");
  await page.getByText("Apply policy").click();
  await expect(page.locator(".toast")).toContainText("Policy saved");
  expect(errors).toEqual([]);
});
test("WebSocket resnapshot after loss of a gateway", async ({
  page,
  request,
}) => {
  await page.goto("/systems/S1/devices/A1");
  await expect(page.locator(".diagram")).toContainText("Trace");
  const auth = await (
    await request.post("/api/v1/login", {
      data: { role: "admin", password: password("S1") },
    })
  ).json();
  const res = await request.post("/api/v1/scenarios/crash", {
    headers: { Authorization: "Bearer " + auth.token },
  });
  expect(res.ok()).toBeTruthy();
  await expect(page.locator(".work .status")).toContainText("Gateway offline");
  await expect(page.locator(".work .status")).not.toContainText(
    "Gateway offline",
    { timeout: 35000 },
  );
  await expect(page.locator(".diagram")).toContainText("Trace");
});
