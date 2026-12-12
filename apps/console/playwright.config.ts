import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "e2e",
  timeout: 240000,
  workers: 1,
  expect: { timeout: 15000 },
  use: {
    baseURL: "http://127.0.0.1:8301",
    channel: process.env.CIVIC_BROWSER || "chrome",
    viewport: { width: 1536, height: 930 },
    launchOptions: { args: ["--enable-unsafe-swiftshader"] },
  },
});
