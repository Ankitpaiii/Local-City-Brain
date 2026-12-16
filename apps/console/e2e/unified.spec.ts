import {test, expect} from "@playwright/test";

test("live forecast displays all S4 lab channels and opens device details", async ({page})=>{
  await page.goto(process.env.CIVIC_LIVE ? "http://127.0.0.1:9201/" : "/");
  await page.getByRole("navigation").getByRole("button",{name:"AI Predictions"}).click();
  await expect(page).toHaveURL(/forecast$/);
  const grid=page.locator("article").filter({hasText:"Unified device forecast"});
  await expect(grid.locator("button")).toHaveCount(12);
  await expect(grid).toContainText("Score");
  await grid.getByRole("button",{name:/A1 Drainage/}).click();
  await expect(page).toHaveURL(/systems\/S1\/devices\/A1/);
  await expect(page.getByText(/Unified forecast \//).first()).toBeVisible();
});
