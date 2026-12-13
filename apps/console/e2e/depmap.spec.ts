import {test,expect} from "@playwright/test";
import fs from "node:fs";

test("map controls, cascade, read-only what-if and storm timeline",async({page})=>{
  const errors:string[]=[],writes:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(r.method()==="POST")writes.push(r.url())});
  await page.goto("/map");
  const node=(id:string)=>page.locator('.dm-n[data-id="'+id+'"]');
  const panel=page.locator(".dm-panel");
  const control=(name:string)=>page.locator(".dm").getByRole("button",{name,exact:true});
  const tab=(name:string)=>page.getByRole("tab",{name,exact:true});
  await expect(page.locator(".dm-n.device")).toHaveCount(12);
  await expect(page.locator(".dm-e.dev")).toHaveCount(13);
  await expect(page.locator(".dm-n.outcome")).toHaveCount(12);
  await expect(panel).toContainText(/Load \d{3,4} W/);
  await page.getByLabel("Find a component").fill("Structural");
  await expect(node("C2")).not.toHaveClass(/dim/);
  await expect(node("A2")).toHaveClass(/dim/);
  await page.getByLabel("Find a component").clear();
  await control("Devices").click();
  await expect(page.locator(".dm-n.device")).toHaveCount(0);
  await control("Devices").click();
  await control("S3").click();
  await expect(node("A2")).toHaveClass(/dim/);
  await control("S3").click();
  await control("Trace longest cascade").click();
  await expect(page.locator(".dm-trace")).toContainText("5 devices");
  await control("Trace longest cascade").click();
  for(const [name,selector] of [["Link labels",".dm-el"],["Live flow",".dm-e.flow"],["Single points of failure",".dm-spof"]]){
    const toggle=page.locator(".dm-bar").getByText(name,{exact:true});
    await toggle.click();
    await expect(page.locator(selector)).toHaveCount(0);
    await toggle.click();
    await expect(page.locator(selector).first()).toBeVisible();
  }
  await control("Present").click();
  await expect(page.locator(".dm")).toHaveClass(/present/);
  await page.keyboard.press("Escape");
  await expect(page.locator(".dm")).not.toHaveClass(/present/);
  const graph=page.locator(".dm-stage svg > g");
  await control("Fit to screen").click();
  const fit=await graph.getAttribute("transform");
  await control("Zoom in").click();
  await expect(graph).not.toHaveAttribute("transform",fit!);
  await control("Fit to screen").click();
  await tab("What-if").click();
  await control("Grid collapse in rain").click();
  const lost=page.locator(".dm-big b").first();
  await expect(lost).toHaveText("0");
  await page.getByLabel("Local Brain on Auto").uncheck();
  await expect(lost).toHaveText("5");
  await control("Clear all").click();
  await node("A2").click();
  await control("Grid outage").click();
  await expect(lost).toHaveText("0");
  await control("Battery depletion").click();
  await expect(lost).toHaveText("5");
  await control("Host crash").click();
  await expect(lost).toHaveText("12");
  await control("Radio partition").click();
  await expect(page.locator(".dm-e.stale")).toHaveCount(12);
  await tab("Storm replay").click();
  const slider=page.getByLabel("Simulated tick");
  await slider.press("Home");
  await expect(panel).toContainText("Nothing has happened");
  await control("▶ Play").click();
  await expect(panel).toContainText("WAN offline changes nothing");
  await slider.press("End");
  await expect(panel).toContainText("Rainfall:");
  await tab("Live").click();
  await page.setViewportSize({width:390,height:844});
  await node("A1").click();
  await expect(panel.locator("h2")).toContainText("Drainage");
  await control("Open workspace").click();
  await expect(page).toHaveURL(/systems\/S1\/devices\/A1/);
  expect(errors).toEqual([]);
  expect(writes).toEqual([]);
});

test("selected live link ages, becomes stale and recovers without reload",async({page,request})=>{
  const base="http://127.0.0.1:8303/api/v1";
  const pw=JSON.parse(fs.readFileSync("../../.test-browser/credentials.json","utf8")).S3.operator;
  const {token}=await(await request.post(base+"/login",{data:{role:"operator",password:pw}})).json();
  const headers={Authorization:"Bearer "+token};
  const initial=(await(await request.get(base+"/systems")).json()).devices.B1.faults;
  expect(initial).not.toContain("Radio loss");
  const fault=async(enabled:boolean)=>expect((await request.post(base+"/devices/B1/faults",{headers,data:{name:"Radio loss",enabled}})).ok()).toBeTruthy();
  // Deliver S2 last, while an S1 to S3 link already has keyboard focus.
  let release!:()=>void;
  const ready=new Promise<void>(resolve=>{release=resolve});
  await page.routeWebSocket("ws://127.0.0.1:8302/api/v1/stream",async route=>{
    await ready;
    route.connectToServer();
  });
  await page.goto("/map");
  const edge=page.locator('[data-e="A3:conflicts:B1"]');
  await expect(edge).toHaveCount(1);
  await edge.focus();
  release();
  await expect(page.locator(".dm-n.device")).toHaveCount(12);
  await expect(edge).toBeFocused();
  await page.keyboard.press("Enter");
  const panel=page.locator(".dm-panel");
  await expect(panel.locator("h2")).toContainText("A3 Road → B1 Traffic");
  await expect(panel).toContainText("Fresh");
  try{
    await fault(true);
    await expect(panel).toContainText("Stale or unknown");
    await expect(page.locator(".dm-e.stale")).toHaveCount(2);
  }finally{
    await fault(false);
    await request.post(base+"/logout",{headers});
  }
  await expect(panel).toContainText("Fresh");
  await expect(page.locator(".dm-e.stale")).toHaveCount(0);
});
