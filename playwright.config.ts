import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  testMatch: "*.e2e.ts",
  // The software GPU draws the lit, textured rooms at ~60-80 ms a frame (a real GPU: vsync, ~16 ms).
  timeout: 120_000,
  webServer: {
    command: "npx vite --port 5199 --strictPort",
    url: "http://localhost:5199",
    reuseExistingServer: true,
  },
  use: {
    baseURL: "http://localhost:5199",
    video: "on", // reviewed frame by frame, see README
    // Headless Chromium has no GPU; SwiftShader gives it WebGL.
    launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
  },
});
