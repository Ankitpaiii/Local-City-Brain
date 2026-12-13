import {test,expect} from "@playwright/test";
import fs from "node:fs";
test.skip(!process.env.VELXIO,"Requires Velxio");
test("S4 G4 radio, board controls and dashboard synchronization",async({page,context,request})=>{
 const api="http://127.0.0.1:9204/api/v1";
 const password=JSON.parse(fs.readFileSync("../../.test-velxio/credentials.json","utf8")).S4.operator;
 const state=async()=>await (await request.get(api+"/systems")).json();
 const initial=await state();
 test.setTimeout(360000);
 const errors:string[]=[];
 page.on("pageerror",e=>errors.push(e.message));
 const dashboard=await context.newPage();
 await dashboard.goto("http://127.0.0.1:9201/devices");
 await page.goto("http://127.0.0.1:5178/editor?civic=cascade&device=D1",{waitUntil:"domcontentloaded"});
 const panel=page.locator("#civic-controls");
 await expect(panel).toBeVisible({timeout:60000});
 await expect(page.getByLabel("CIVIC readback")).toHaveValue("D1");
 await panel.getByLabel("Operator password").fill(password);
 await panel.getByText("Sign in",{exact:true}).click();
 await expect(panel.getByText("Sign out",{exact:true})).toBeVisible();
 const {token}=await(await request.post(api+"/login",{data:{role:"operator",password}})).json();
 const headers={Authorization:"Bearer "+token};
 for(const [id,name] of [["D1","Overload"],["D2","Water leak"],["D3","Gas leak"]]){
 const url=api+"/devices/"+id;
 expect(initial.devices[id].faults).not.toContain(name);
 console.log("Testing",id);
 await page.getByLabel("CIVIC readback").selectOption(id);
 const btn=panel.getByRole("button",{name,exact:true});
 const badge=dashboard.locator('.badge[aria-label^="'+id+' "]').first();
 await expect(btn).toBeEnabled();
 try{
 await page.locator('[data-component-id="'+id.toLowerCase()+'-button0"] wokwi-pushbutton').first().click();
 await expect(btn).toHaveAttribute("aria-pressed","true");
 await expect(badge).toContainText(name);
 await expect.poll(async()=>(await state()).devices[id].result.mode).toBe("Home alarm");
 await expect.poll(async()=>(await state()).transport.chips[id]?.gateway).toBe("G4");
 expect((await state()).transport.chips[id].ok).toBeTruthy();
 await request.post(url+"/faults",{headers,data:{name,enabled:false}});
 await expect(btn).toHaveAttribute("aria-pressed","false");
 await expect(badge).not.toContainText(name);
 await panel.getByLabel("Virtual input").press("End");
 await expect.poll(async()=>(await state()).devices[id].analog).toBe(1023);
 await expect.poll(async()=>(await state()).devices[id].frame.x).toBe(({D1:4000,D2:30,D3:100} as Record<string,number>)[id]);
 await panel.getByRole("button",{name:"Automatic",exact:true}).click();
 await expect.poll(async()=>(await state()).devices[id].analog).toBeNull();
 }finally{
 await request.post(url+"/faults",{headers,data:{name,enabled:false}});
 await request.post(url+"/analog",{headers,data:{raw:initial.devices[id].analog??null}});
 }
 }
 await request.post(api+"/logout",{headers});
 expect(errors).toEqual([]);
});
