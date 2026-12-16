import {test,expect} from "@playwright/test";

test("password-free demo enforces S4 billing permissions per zone", async ({page,request})=>{
  test.skip(!process.env.CIVIC_ROLE_DEMO,"Requires the local -Demo lab");
  const billing="http://127.0.0.1:9204/api/v1/billing";
  await page.goto("http://127.0.0.1:9201/billing");
  const roles=page.getByLabel("Demo role");
  await expect(roles).toHaveValue("operator");
  await expect(page.getByText("S4 / Read only")).toBeVisible();
  await expect(page.getByText("Save plan")).toHaveCount(0);
  const receipt=()=>page.waitForRequest(r=>r.url().startsWith(billing+"?") && r.method()==="GET");
  const headers=await (await receipt()).allHeaders();
  for(const path of ["/D1/plan","/gateway","/D1/change"]){
    // Empty bodies cannot change plans, gateway credentials or usage.
    const response=await request.post(billing+path,{headers:{authorization:headers.authorization},data:{}});
    expect(response.status()).toBe(403);
  }
  await roles.selectOption("admin");
  await expect(page.getByText("+ Add household")).toBeVisible();
  await expect(page.getByText("S4 / Read only")).toHaveCount(0);
  const admin=await (await receipt()).allHeaders();
  await roles.selectOption("viewer");
  await expect(page.getByText(/Select Operator or Admin below/)).toBeVisible();
  expect((await request.get(billing,{headers:{authorization:admin.authorization}})).status()).toBe(401);
  await roles.selectOption("operator");
  await expect(page.getByText("S4 / Read only")).toBeVisible();
  await page.getByLabel("Local system").selectOption("S1");
  await roles.selectOption("admin");
  await expect(roles).toHaveValue("admin");
  await page.goto("http://127.0.0.1:9201/billing");
  await expect(roles).toHaveValue("operator");
  await expect(page.getByText("S4 / Read only")).toBeVisible();
});
