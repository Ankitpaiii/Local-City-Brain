import {test,expect} from "@playwright/test";
test("S4 home links and forecast",async({page})=>{
 const errors:string[]=[];
 page.on("pageerror",e=>errors.push(e.message));
 await page.goto("http://127.0.0.1:9201/forecast");
 await expect(page.getByText("Drainage overflow",{exact:true})).toBeVisible();
 await expect(page.getByRole("button",{name:/^Gas ·/})).toBeVisible();
 await page.screenshot({path:"../../.test-browser/forecast.png"});
 await page.locator("nav").getByText("Dependency Map").click();
 await expect(page.locator(".dm-n.device")).toHaveCount(12);
 await page.locator('.dm-n[data-id="D3"]').click();
 await expect(page.locator(".dm-panel")).toContainText("Gas");
 await page.getByRole("button",{name:"Open workspace"}).click();
 await expect(page).toHaveURL(/systems\/S4\/devices\/D3/);
 await page.waitForTimeout(800);
 expect(errors).toEqual([]);
});
