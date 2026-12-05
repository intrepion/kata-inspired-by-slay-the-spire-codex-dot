import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    coverage: {
      enabled: process.env.GITHUB_EVENT_NAME === "pull_request",
      provider: "istanbul",
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.d.ts"],
      reporter: ["text-summary"],
    },
  },
});
