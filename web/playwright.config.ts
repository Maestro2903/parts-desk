import { defineConfig } from "@playwright/test";

const API = "http://127.0.0.1:8090";
const CHAT = "http://chat.localhost:4390";

/** Runs the real site and backend against a clean shop. The database must be running. */
export default defineConfig({
  testDir: "e2e",
  // Every test makes its own customer, so they can share one shop.
  fullyParallel: true,
  workers: 4,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: { baseURL: "http://localhost:4390", trace: "retain-on-failure" },
  webServer: [
    {
      command: `uv run python -m tests.browser_shop 8090 ${CHAT}`,
      cwd: "../api",
      url: `${API}/healthz`,
    },
    {
      command: "pnpm exec next build && pnpm exec next start -p 4390",
      url: "http://localhost:4390/login",
      timeout: 180_000,
      env: { API_URL: API, NEXT_PUBLIC_CHAT_URL: CHAT },
    },
  ],
});
