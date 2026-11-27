import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: "./src/setupTests.ts",
    css: true, // a stylesheet imported by a test is the real file, not an empty stub (selfHosted.test.ts reads them)
  },
});
