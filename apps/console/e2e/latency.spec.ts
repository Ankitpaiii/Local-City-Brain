import { test, expect } from "@playwright/test";
import fs from "node:fs";
test.skip(!process.env.VELXIO, "Local Velxio lab");
test("measure live recovery after 15 second transmission outage", async ({
  page,
  request,
}) => {
  const host = "http://127.0.0.1:9204";
  const read = async () =>
    (await (await request.get(host + "/api/v1/latency")).json()).rows[0];
  await page.goto(host + "/latency");
  await expect(page.locator(".latency")).toContainText("3 / 3");
  await page.getByText("S4 · Guest", { exact: true }).click();
  await page
    .locator("form input[type=password]")
    .fill(
      JSON.parse(fs.readFileSync("../../.test-velxio/credentials.json", "utf8"))
        .S4.operator,
    );
  await page.locator("form button.primary").click();
  await page.getByText("Pause transmission", { exact: true }).click();
  await expect(page.locator(".latency")).toContainText("2 / 3");
  await expect.poll(async () => (await read()).waiting).toBeGreaterThan(9);
  await expect(page.locator(".latency")).toContainText("3 / 3", {
    timeout: 22000,
  });
  await expect.poll(async () => (await read()).waiting).toBeLessThan(5);
  await expect
    .poll(
      async () => {
        const r = await read();
        return r.samples.filter((p: number[]) => p[2] >= r.end).length;
      },
      { timeout: 42000 },
    )
    .toBeGreaterThanOrEqual(10);
  const r = await read();
  const samples = r.samples as number[][];
  const stats = (a: number[][]) => {
    const ms = a.map((p) => p[1]).sort((a, b) => a - b);
    return { n: a.length, p95: ms[Math.ceil(0.95 * ms.length) - 1] };
  };
  console.log({
    normal: stats(samples.filter((p) => p[0] < r.start).slice(-30)),
    first: r.reconnect,
    recovery: stats(samples.filter((p) => p[2] >= r.end)),
    waiting: r.waiting,
  });
  expect(r.reconnect).toBeGreaterThan(0);
  await page.screenshot({
    path: "../../.test-browser/latency.png",
    fullPage: true,
  });
});
