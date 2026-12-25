import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    testTimeout: 60_000,
    hookTimeout: 300_000, // first run downloads the MongoDB binary
    fileParallelism: false,
    env: { SIM_ENABLED: "false", SIM_STAGE_SECONDS: "1", MONGODB_URI: "" },
  },
});
