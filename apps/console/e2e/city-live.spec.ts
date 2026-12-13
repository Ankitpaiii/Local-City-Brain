import { test, expect } from "@playwright/test";
import fs from "node:fs";
test("3D city shares live faults, latency and billing", async ({
  page,
  request,
}) => {
  test.skip(!process.env.CIVIC_CITY_TEST, "Uses disposable lab on 8301");
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const creds = JSON.parse(
    fs.readFileSync("../../.test-billing/credentials.json", "utf8"),
  );
  const keys: Record<string, string> = {};
  for (const z of ["S1", "S4"]) {
    const response = await request.post(
      "http://127.0.0.1:830" + z[1] + "/api/v1/login",
      { data: { role: "admin", password: creds[z].admin } },
    );
    keys[z] = (await response.json()).token;
  }
  await page.addInitScript((keys) => {
    for (const [z, t] of Object.entries(keys)) {
      sessionStorage.setItem(z, t);
      sessionStorage.setItem(z + "role", "admin");
    }
  }, keys);
  const billing="http://127.0.0.1:8304/api/v1/billing";
  const headers={Authorization:"Bearer "+keys.S4};
  const post=async(path:string,data:unknown)=>expect((await request.post(billing+path,{headers,data})).ok()).toBeTruthy()
  const state4=await (await request.get(billing,{headers})).json()
  if(!state4.home){
    await post("/homes",{name:"Demo",number:"01",phone:"+12025550113"})
    await post("/D1/plan",{rate:5,units:10,spend:50,recharge:100,days:3})
    await post("/D1/change",{kind:"credit",amount:100,key:crypto.randomUUID()})
  }
  await request.post("http://127.0.0.1:8304/api/v1/billing/location?house=1", {
    headers: { Authorization: "Bearer " + keys.S4 },
    data: { site: "B2", building: 0 },
  });
  const latency = await page.context().newPage();
  await latency.goto("/latency/S1/A1");
  await page.goto("/simulation");
  const map = page.locator(".sim-map");
  const btn = (name: string) => map.getByRole("button", { name, exact: true });
  const pin = map.locator('[data-id="A1"]');
  await expect(pin).toBeVisible();
  await expect(map.locator(".sensor-pin")).toHaveCount(12);
  await page.waitForTimeout(1800);
  await page.screenshot({ path: "../../.test-billing/city.jpg" });
  await btn("Heat map").click();
  await map.getByLabel("Heat layer").selectOption("latency");
  await expect(pin).toContainText("ms");
  await map.getByLabel("Heat layer").selectOption("health");
  await pin.click();
  const panel = map.locator(".city-inspector");
  await expect(panel).toContainText("Delivery");
  const state = async () =>
    (await (await request.get("http://127.0.0.1:8301/api/v1/systems")).json())
      .devices.A1;
  const fault = (enabled: boolean) =>
    request.post("http://127.0.0.1:8301/api/v1/devices/A1/faults", {
      headers: { Authorization: "Bearer " + keys.S1 },
      data: { name: "Rainfall", enabled },
    });
  try {
    await btn("Rainfall").click();
    await expect.poll(async () => (await state()).faults).toContain("Rainfall");
    await expect(pin).toHaveAttribute("data-status", /Rainfall/);
    await expect(latency.locator(".txNotice")).toContainText("Rainfall");
    await fault(false);
    await expect(pin).not.toHaveAttribute("data-status", /Rainfall/);
    await latency.goto("/map")
    await fault(true)
    await expect(pin).toHaveAttribute("data-status", /Rainfall/)
    await expect(latency.locator('.dm-n[data-id="A1"]')).toContainText("Rainfall")
    await fault(false)
    await expect(pin).not.toHaveAttribute("data-status", /Rainfall/)
    await btn("Pause transmission 15 s").click();
    await expect(panel).toContainText("Transmission paused");
    await btn("Reconnect").click();
  } finally {
    await fault(false);
  }
  await btn("Homes").click();
  await expect(panel).toContainText("spent");
  await btn("Move pin").click();
  await map.getByLabel("Neighbourhood").selectOption("D2");
  await btn("Save building 1").click();
  await expect(panel).toContainText("Whitefield");
  await expect(map.locator(".civic-roof").first()).toBeVisible();
  await btn("Open billing").click();
  await expect(page.locator(".bill")).toContainText("Demo");
  expect(errors).toEqual([]);
});
