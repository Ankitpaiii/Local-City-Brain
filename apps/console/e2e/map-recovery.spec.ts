import {test,expect} from "@playwright/test";
test("map separates recorded packets, reserve selection and receiver outages", async ({page})=>{
 test.skip(!process.env.CIVIC_ROLE_DEMO,"Requires local demo data");
 const errors:string[]=[];
 page.on("request",r=>{if(r.method()==="POST"&&!r.url().endsWith("/probe"))errors.push(r.url())});
 page.on("pageerror",e=>errors.push(e.message));
 await page.goto("http://127.0.0.1:9201/map");
 const area=page.getByLabel("Recovery and routing");
 const picker=page.getByLabel("Recovery device");
 await expect(picker.locator("option")).toHaveCount(12);
 const ids=await picker.locator("option").evaluateAll(opts=>opts.map(o=>(o as HTMLOptionElement).value));
 for(const id of ids){
   await picker.selectOption(id);
   await expect(area.locator(".rlPath b")).toContainText(id);
 }
 await picker.selectOption("A1");
 await expect(area.getByText("Full packet journey")).toBeVisible();
 await page.getByRole("tab",{name:"What-if"}).click();
 await page.getByText("Grid collapse in rain",{exact:true}).click();
 await expect(area).toContainText("would take over");
 await picker.selectOption("A2");
 const fault=(name:string)=>page.locator(".dm-faults").getByRole("button",{name,exact:true});
 await fault("R1 failure").click();
 await expect(area).toContainText("R2 would take over");
 await fault("R2 failure").click();
 await expect(area).toContainText("No verified reserve");
 await page.getByRole("button",{name:"Clear all"}).click();
 for(const id of ids){
   await picker.selectOption(id);
   await fault("Power loss").click();
   await expect(area).toContainText(/R[12] would take over/);
   await fault("R1 failure").click();
   await expect(area).toContainText("R2 would take over");
   await fault("R2 failure").click();
   await expect(area).toContainText("No verified reserve");
   await page.getByRole("button",{name:"Clear all"}).click();
   const g=await area.locator(".rlHop").first().innerText();
   await area.getByText("Fail "+g.slice(0,2),{exact:true}).click();
   await expect(area).toContainText("lowest eligible relay cost");
   await expect(page.locator('[data-radio-hop="'+id+'-'+g.slice(0,2)+'"][data-status="failed"]')).toHaveCount(1);
   await expect(page.locator("[data-radio-route]")).toHaveAttribute("data-radio-route",new RegExp("^"+id+"-[ABCD][123]-.*G[1-4]$"));
   await area.getByText("Test isolated route").click();
   await expect(area.locator("output")).toContainText(id+" → ");
   await expect(area.locator("output")).toContainText("RX verified");
   await area.getByText("Restore "+g.slice(0,2),{exact:true}).click();
 }
 for(const g of ["G1","G2","G3","G4"])await area.getByText("Fail "+g,{exact:true}).click();
 await expect(area).toContainText("No route");
 await expect(page.locator('[data-status="projected"][data-radio-hop]')).toHaveCount(0);
 await page.getByRole("tab",{name:"Live",exact:true}).click();
 await expect(area).toContainText("Live recovery");
 expect(errors).toEqual([]);
});
