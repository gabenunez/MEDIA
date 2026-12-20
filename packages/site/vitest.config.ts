import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "@media-app/site",
    environment: "node",
    include: ["lib/**/*.test.ts", "components/**/*.test.ts"],
  },
});
