import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: "./src/setupTests.ts",
    css: true, // a stylesheet imported by a test is the real file, not an empty stub (selfHosted.test.ts reads them)
    // The slowest test takes under 1 s on a quiet machine. While other apps loaded it (2026-11-30), 8 of 620 ran
    // 5.9 to 8.7 s and failed the default 5 s; the same tree passed on a re-run. 15 s keeps a busy machine from
    // failing a sound test, while a test that truly hangs still fails.
    testTimeout: 15_000,
  },
});
