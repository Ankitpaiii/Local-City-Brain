import {test,expect} from "@playwright/test";
test("Velxio shows live receipts and alternative radio paths for each node",async({page})=>{
  test.skip(!process.env.CIVIC_ROLE_DEMO,"Needs the local Velxio demo");
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.goto("http://127.0.0.1:5178/editor?civic=cascade");
  const select=page.getByLabel("CIVIC readback");
  const panel=page.locator("#civic-mesh");
  await panel.locator("summary").click();
  const groups=[["A1","A3","C2"],["A2","C1","C3"],["B1","B2","B3"],["D1","D2","D3"]];
  for(const [index,ids] of groups.entries()){
    const g="G"+(index+1);
    await panel.getByText("Fail "+g,{exact:true}).click();
    for(const id of ids){
      await select.selectOption(id);
      await panel.getByText("Test isolated route").click();
      await expect(panel.locator("output")).toContainText(id+" → ");
      await expect(panel.locator("output")).toContainText("RX verified");
      await expect(page.locator("#civic-route")).toContainText(id+" → "+g);
      await expect(panel.locator("pre")).toContainText(new RegExp(id+" → [ABCD][123] → "));
    }
    await panel.getByText("Restore "+g,{exact:true}).click();
    await expect(panel.locator("pre")).toContainText(ids[2]+" → "+g+" · preferred");
  }
  expect(errors).toEqual([]);
});
