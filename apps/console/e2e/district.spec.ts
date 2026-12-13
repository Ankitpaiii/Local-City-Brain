import { test, expect } from "@playwright/test";
import { conditions, plan, start, siteIds } from "../src/route";
test("local evidence and route choice", () => {
  const d = (id: string) =>
    ({
      manifest: { id, zone: "S1" },
      at: 100,
      health: "healthy",
      frame: { valid: true, power: true, x: 0 },
      result: { value: 0, alert: 0 },
    }) as any;
  const a = d("A3"),
    f = d("A1"),
    c = d("C2");
  const route = (time = 100) =>
    plan(start, conditions([a, f, c], [], false, false, time, 99)).path;
  expect(route()).toContain(siteIds.A3);
  a.frame.valid = false;
  expect(route()).toContain(siteIds.A3);
  expect(route(112)).toContain(siteIds.C2);
  a.frame.valid = true;
  a.frame.blocked = true;
  expect(route()).not.toContain(siteIds.A3);
});
test("district interaction", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("http://127.0.0.1:9201/district");
  await expect(page.locator(".town canvas")).toBeVisible();
  await expect(page.locator("[data-photo]")).toHaveText(
    /Aerial imagery|Partial|Offline/,
    { timeout: 30000 },
  );
  await page.waitForTimeout(500);
  await page.screenshot({ path: "../../.test-browser/district.png" });
  const btn = (name: string) => page.getByRole("button", { name, exact: true });
  await btn("Drop cloud").click();
  await expect(page.locator(".townRoute")).toContainText("Via A3");
  await btn("Dispatch").click();
  await btn("Block road").click();
  await expect(page.locator(".townRoute")).toContainText(/Via C2/);
  await btn("Top view").click();
  await btn("Zoom in").click();
  await btn("3D view").click();
  await page.locator('[data-site="A1"]').click();
  await expect(page.getByLabel("Sensor site")).toHaveValue("A1");
  await btn("Pause").click();
  await btn("Follow").click();
  await btn("Dispatch").click();
  await expect(page.locator(".townRoute")).toContainText(
    "Arrived at hospital",
    { timeout: 150000 },
  );
  await btn("Restart").click();
  expect(errors).toEqual([]);
});

import { match, applyTraffic } from "../src/flow";
test("a matched delay changes routing and expires", () => {
  const flow = {
    currentSpeed: 5,
    confidence: 0.95,
    roadClosure: false,
    currentTravelTime: 80,
    freeFlowTravelTime: 15,
    coordinates: {
      coordinate: [
        { latitude: 12.93149, longitude: 77.62261 },
        { latitude: 12.93149, longitude: 77.62264 },
      ],
    },
  };
  const s = match("A3", flow)!;
  expect(s.delay).toBe(65);
  expect(match("C2", flow)).toBeNull();
  expect(match("A3", { ...flow, confidence: 0.2 })).toBeNull();
  for (const age of [0, 121]) {
    const c = { reason: "", cloud: true, closed: new Set<string>(), delay: {} };
    applyTraffic(c, [s], s.at + age);
    expect(plan(start, c).path).toContain(age ? siteIds.A3 : siteIds.C2);
  }
});
