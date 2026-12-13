import { test, expect, Page } from "@playwright/test";
import fs from "node:fs";
test.skip(!process.env.VELXIO, "Requires the local four-zone lab");
test("A1 transmission controls synchronize the four open views", async ({
  context,
  page,
  request,
}) => {
  const host = "http://127.0.0.1:9201";
  const errors: string[] = [];
  const open = async (tab: Page, path: string) => {
    tab.on("pageerror", (e) => errors.push(e.message));
    await tab.goto(host + path);
  };
  const sign = async (tab: Page) => {
    await tab
      .locator("nav .bottom")
      .getByText("Sign in", { exact: true })
      .click();
    await tab
      .locator("form input[type=password]")
      .fill(
        JSON.parse(
          fs.readFileSync("../../.test-velxio/credentials.json", "utf8"),
        ).S1.operator,
      );
    await tab.locator("form button.primary").click();
    await expect(tab.locator("nav .bottom")).toContainText("operator");
  };
  const map = await context.newPage(),
    overview = await context.newPage(),
    work = await context.newPage();
  await Promise.all([
    open(page, "/latency/S1/A1"),
    open(map, "/map"),
    open(overview, "/"),
    open(work, "/systems/S1/devices/A1"),
  ]);
  await sign(work);
  await sign(page);
  const badge = overview.locator('.badge[aria-label="A1 Drainage"]').first();
  const a = map.locator('.dm-n[data-id="A1"]');
  const edge = map.locator('g:has(> [data-e="A1:informs:A3"]) > .dm-e');
  await expect(badge).toBeVisible();
  await expect(page.locator(".latency")).toContainText("3 / 3");
  for (const tab of [work, page]) {
    await tab
      .getByRole("button", { name: "Pause transmission", exact: true })
      .click();
    await Promise.all([
      expect(badge).toContainText("Transmission paused"),
      expect(a).toContainText("Transmission paused"),
      expect(edge).toHaveClass(/interrupted/),
      expect(work.locator(".work .status").first()).toContainText(
        "Transmission paused",
      ),
      expect(page.locator(".beats")).toContainText("Transmission paused"),
    ]);
    await expect(page.locator(".latency")).toContainText("2 / 3");
    await expect(edge).toHaveClass(/stale/);
    if (tab === page)
      await work.getByText("Reconnect now", { exact: true }).click();
    await expect(page.locator(".latency")).toContainText("3 / 3", {
      timeout: 22000,
    });
    await expect(badge).not.toContainText(/paused|Reconnecting|No heartbeat/);
    await expect(edge).not.toHaveClass(/interrupted|stale/);
  }
  expect(errors).toEqual([]);
});
