import { test, expect } from "@playwright/test";
import fs from "node:fs";
test.skip(!process.env.VELXIO, "Velxio lab only");
test("sync editor changes to the open overview", async ({
  page,
  context,
  request,
}) => {
  const dashboard = await context.newPage();
  await dashboard.goto("http://127.0.0.1:9201/");
  await page.goto("http://127.0.0.1:5178/editor?civic=cascade", {
    waitUntil: "domcontentloaded",
  });
  const credentials = JSON.parse(
    fs.readFileSync("../../.test-velxio/credentials.json", "utf8"),
  );
  const panel = page.locator("#civic-controls");
  await expect(panel).toBeVisible({ timeout: 60000 });
  for (const [id, z, name, part] of [
    ["A1", "S1", "Pump jam", "drainage-button1"],
    ["A2", "S2", "Stale meter", ""],
    ["B2", "S3", "Lamp fault", ""],
    ["B3", "S3", "Radio loss", ""],
  ]) {
    const base = "http://127.0.0.1:920" + z[1] + "/api/v1";
    const badge = dashboard
      .locator('.badge[aria-label^="' + id + ' "]')
      .first();
    await expect(badge).toBeVisible({ timeout: 30000 });
    await page.getByLabel("CIVIC readback").selectOption(id);
    const button = panel.getByRole("button", { name, exact: true });
    await expect(button).toHaveAttribute("aria-pressed", "false");
    await panel.getByLabel("Operator password").fill(credentials[z].operator);
    await panel.getByText("Sign in", { exact: true }).click();
    await expect(button).toBeEnabled();
    const state = async () =>
      (await (await request.get(base + "/systems")).json()).devices[id].faults;
    expect(await state()).not.toContain(name);
    try {
      if (part) {
        const target = page
          .locator('[data-component-id="' + part + '"] wokwi-pushbutton')
          .first();
        await target.hover();
        const rect = await target.boundingBox();
        await page.mouse.down();
        await page.mouse.move(
          rect!.x + rect!.width / 2 + 12,
          rect!.y + rect!.height / 2,
          { steps: 4 },
        );
        await page.mouse.move(
          rect!.x + rect!.width / 2,
          rect!.y + rect!.height / 2,
          { steps: 4 },
        );
        await page.mouse.up();
        await expect(button).toHaveAttribute("aria-pressed", "false");
        await target.click({ timeout: 30000 });
      } else await button.click();
      await expect(button).toHaveAttribute("aria-pressed", "true");
      await expect(badge).toContainText(name);
      await expect(panel.locator("#vxbrain")).toContainText("Protected",{timeout:25000});
      const live=await (await request.get(base+"/systems")).json();
      expect(live.transport.chips[id].gateway).toBe("G"+z[1]);
      expect(live.devices[id].brain.service).toBeTruthy();
      expect(await state()).toContain(name);
      await button.click();
      await expect(button).toHaveAttribute("aria-pressed", "false");
      await expect(badge).not.toContainText(name);
      console.log(id, "live and cleared");
    } finally {
      if ((await state()).includes(name)) {
        const { token } = await (
          await request.post(base + "/login", {
            data: { role: "operator", password: credentials[z].operator },
          })
        ).json();
        const headers = { Authorization: "Bearer " + token };
        await request.post(base + "/devices/" + id + "/faults", {
          headers,
          data: { name, enabled: false },
        });
        await request.post(base + "/logout", { headers });
      }
      await panel.getByText("Sign out", { exact: true }).click();
    }
  }
});
test("import both circuits", async ({ page }) => {
  page.on("pageerror", (e) => console.log(e.message.slice(0, 200)));
  for (const [key, count] of [
    ["pilot", 4],
    ["cascade", 12],
  ]) {
    await page.goto("http://127.0.0.1:5178/editor?civic=" + key, {
      waitUntil: "domcontentloaded",
    });
    await expect(page.getByText(new RegExp(count + " boards ·"))).toBeVisible({
      timeout: 60000,
    });
    if (key === "cascade") {
      await page.getByLabel("CIVIC readback").selectOption("B2");
      await expect(page.getByText(/RX c105/)).toBeVisible();
      await expect(
        page.getByText("Inspect dependencies", { exact: false }),
      ).toHaveAttribute("href", /9203.*B2/);
    }
    await page.screenshot({
      path: "../../docs/screens/velxio-" + key + ".png",
    });
  }
});
test("real radio and predictive chain", async ({ page, request }) => {
  const base = "http://127.0.0.1:9201";
  const pw = JSON.parse(
    fs.readFileSync("../../.test-velxio/credentials.json", "utf8"),
  ).S1.operator;
  await page.goto(base + "/systems/S1/devices/A1");
  await page.locator("nav").getByText("Sign in").click();
  await page.locator("input[type=password]").fill(pw);
  await page.locator("form button.primary").click();
  await page.getByText("CIVIC Console", { exact: true }).click();
  await expect(page.locator(".work")).toContainText("RX verified", {
    timeout: 30000,
  });
  await page.getByText("Rainfall", { exact: true }).click();
  try {
    await expect(page.locator(".work")).toContainText(
      "Projected critical water level",
      { timeout: 30000 },
    );
    await page.screenshot({ path: "../../docs/screens/cascade.png" });
    const s = await (await request.get(base + "/api/v1/systems")).json();
    expect(s.devices.A1.frame.x).toBeLessThan(70);
    await expect
      .poll(async () => {
        const r = await (await request.get(base + "/api/v1/systems")).json();
        return (
          r.devices.A3.inputs["Predicted flood"] &&
          r.devices.A3.result.mode === "Caution" &&
          r.devices.A1.frame.x < 70
        );
      })
      .toBeTruthy();
    await expect
      .poll(async () => {
        const r = await (
          await request.get("http://127.0.0.1:9203/api/v1/systems")
        ).json();
        return (
          r.devices.B1.inputs["NS route"] === "Excluded" &&
          r.devices.B2.feedback === 90
        );
      })
      .toBeTruthy();
  } finally {
    await page
      .locator(".faults button")
      .filter({ hasText: "Rainfall" })
      .click();
  }
});
