import {test,expect} from "@playwright/test";
test("live city and Velxio share device channels",async({page,context})=>{
 test.skip(!process.env.CIVIC_LIVE,"Requires live Velxio")
 const errors:string[]=[]
 page.on("pageerror",e=>errors.push(e.message))
 await page.goto("http://127.0.0.1:9201/")
 await page.getByRole("button",{name:"3D City",exact:true}).click()
 await expect(page.locator(".sensor-pin")).toHaveCount(12)
 const editor=await context.newPage()
 await editor.goto("http://127.0.0.1:5178/editor?civic=cascade&device=A1",{waitUntil:"domcontentloaded"})
 const channel=editor.getByLabel("CIVIC readback")
 await expect(channel).toBeVisible({timeout:90000})
 const ids=await page.locator(".sensor-pin").evaluateAll(pins=>pins.map(p=>p.getAttribute("data-id")!))
 for(const id of ids){
   await channel.selectOption(id)
   await expect(editor.locator("#civic-controls")).toContainText("faults")
 }
 await page.bringToFront()
 await page.getByRole("button",{name:"Homes",exact:true}).click()
 await page.getByText("Sign in to S4 for household pins").click()
 await expect(page.locator(".overlay form")).toBeVisible()
 await page.locator(".overlay .close").click()
 await page.locator(".city-inspector").getByText("Close",{exact:true}).click()
 const area=page.getByLabel("Neighbourhood")
 for(const key of ["Purple18","A2","D2"]){
 await Promise.all([page.waitForResponse(r=>r.url().endsWith("/"+key+".json")&&r.ok()),area.selectOption(key)])
 }
 await page.getByRole("button",{name:"City overview"}).click()
 await expect(page.locator(".sim-view canvas")).toBeVisible()
 expect(errors).toEqual([])
})
