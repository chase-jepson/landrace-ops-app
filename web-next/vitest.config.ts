import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/__tests__/setup.ts"],
    include: [
      "src/**/*.test.{ts,tsx}",
      "app/**/*.test.{ts,tsx}",
      "lib/**/*.test.{ts,tsx}",
      "components/**/*.test.{ts,tsx}",
      "__tests__/**/*.test.{ts,tsx}"
    ],
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      include: ["app/**", "components/**", "lib/**", "src/**"],
      exclude: ["**/*.test.*", "**/*.config.*", "src/__tests__/**"]
    }
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "."),
      // `server-only` is a Next.js virtual module unresolved at vitest time.
      // Alias to a noop file so importing modules under test does not crash.
      "server-only": path.resolve(__dirname, "src/__tests__/server-only-stub.ts")
    }
  }
});
