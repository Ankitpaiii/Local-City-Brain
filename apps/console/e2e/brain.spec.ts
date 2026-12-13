import { test, expect } from "@playwright/test";
import fs from "node:fs";
test.skip(!process.env.VELXIO, "Velxio lab only");
test("reserve transfer, rollback and paired replay across both sites", async ({
  page,
  context,
  request,
}) => {
  const base = "http://127.0.0.1:9201";
  const url = base + "/api/v1";
  const password = JSON.parse(
    fs.readFileSync("../../.test-velxio/credentials.json", "utf8"),
  ).S1.operator;
  const snapshot = async () =>
    await (await request.get(url + "/systems")).json();
  const before = await snapshot();
  expect(before.devices.A1.faults).toEqual([]);
  expect(before.devices.A1.brain.mode).toBe("Auto");
  expect(before.radio.partition).toBe(false);
  await page.goto(base + "/brain/S1/A1");
  const editor = await context.newPage();
  await editor.goto("http://127.0.0.1:5178/editor?civic=cascade", {
    waitUntil: "domcontentloaded",
  });
  const panel = editor.locator("#civic-controls");
  await expect(panel).toBeVisible({ timeout: 60000 });
  await panel.getByLabel("Operator password").fill(password);
  await panel.getByText("Sign in", { exact: true }).click();
  const click = async (name: string) => {
    await panel.getByRole("button", { name, exact: true }).click();
  };
  const phase = page.locator(".brainGrid article").first().locator("h3");
  await expect(page.locator(".fleet button")).toHaveCount(12);
  await expect(
    editor.locator(
      '[data-component-type="led"][data-component-id$="-reserve1"]',
    ),
  ).toHaveCount(12);
  try {
    await click("Pump jam");
    await expect(phase).toContainText("Protected");
    const channel = (await snapshot()).devices.A1.brain.active;
    await expect(panel.locator("#vxbrain")).toContainText(channel + " active");
    await click(channel + " failure");
    await expect(page.locator(".hardware .failed")).toContainText(channel);
    await expect(page.locator(".hardware .active")).not.toContainText(channel);
    await expect(phase).toContainText("Protected");
    await click("Benchmark");
    await expect(page.locator(".replay")).toHaveCount(2);
    await expect(editor.locator("#vxbrain footer")).toContainText(
      "availability",
    );
    await page.screenshot({
      path: "../../docs/screens/local-brain.png",
      fullPage: true,
    });
    await editor.screenshot({ path: "../../docs/screens/editor-brain.png" });
    await click("Backup feedback loss");
    await expect(phase).toContainText("Escalate");
    await click("Backup feedback loss");
    await expect(phase).toContainText("Protected");
    await click(channel + " failure");
    await click("Pump jam");
    await expect(phase).toContainText("Primary");
    await click("Isolate G1");
    await expect(page.getByText("Reconnect G1")).toBeVisible();
    await click("Reconnect G1");
    await expect(page.getByText("Isolate G1")).toBeVisible();
    await page.locator("nav").getByText("Sign in").click();
    await page.locator("input[type=password]").fill(password);
    await page.locator("form button.primary").click();
    await page.getByText("Pause automatic transfers").click();
    await expect(panel.getByText("S1 · Enable transfers")).toBeVisible();
    await page.getByText("Enable automatic transfers").click();
    await expect(panel.getByText("S1 · Pause transfers")).toBeVisible();
    await page.goto(base);
    await expect(page.locator(".lab .badge")).toHaveCount(12);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: "../../docs/screens/brain-overview.png" });
  } finally {
    const { token } = await (
      await request.post(url + "/login", {
        data: { role: "operator", password },
      })
    ).json();
    const headers = { Authorization: "Bearer " + token };
    const s = await snapshot();
    for (const name of s.devices.A1.faults.filter((n: string) =>
      ["R1 failure", "R2 failure", "Pump jam", "Backup feedback loss"].includes(
        n,
      ),
    ))
      await request.post(url + "/devices/A1/faults", {
        headers,
        data: { name, enabled: false },
      });
    for (const action of [
      s.radio.partition ? "Reconnect" : null,
      s.brainMode === "Observe" ? "Auto" : null,
    ].filter(Boolean))
      await request.post(url + "/devices/A1/brain", {
        headers,
        data: { action },
      });
    await request.post(url + "/logout", { headers });
  }
});
