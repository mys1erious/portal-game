import { defineConfig } from "@playwright/test";

// PW_PORT lets several checkouts run their own dev server side by side.
declare const process: { env: Record<string, string | undefined> }; // no Node types in tsconfig
const port = process.env.PW_PORT ?? "5199";

export default defineConfig({
  testDir: "e2e",
  testMatch: "*.e2e.ts",
  // The software GPU draws the lit, textured rooms at ~60-80 ms a frame (a real GPU: vsync, ~16 ms).
  timeout: 120_000,
  webServer: {
    command: `npx vite --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    reuseExistingServer: true,
  },
  use: {
    baseURL: `http://localhost:${port}`,
    video: "on", // reviewed frame by frame, see README
    // SwiftShader gives headless Chromium WebGL on any machine; PW_GPU=1 uses the real GPU (Windows).
    launchOptions: {
      args: process.env.PW_GPU
        ? ["--use-angle=d3d11", "--ignore-gpu-blocklist"]
        : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    },
  },
});
