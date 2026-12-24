import type { Page } from "@playwright/test";
import { expect, say, test } from "./shop";

/** How many bubbles have moved in since this was last asked. */
const moved = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { moved: number };
    const count = w.moved;
    w.moved = 0;
    return count;
  });

test("a new bubble moves in once, and old ones stay still", async ({ page, customer }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { moved: number };
    w.moved = 0;
    document.addEventListener("animationstart", (event) => {
      if (event.animationName === "bubble") w.moved++;
    });
  });
  await customer(page);
  await say(page, "activa horn 1");
  await expect(page.getByText("not confirmed yet").first()).toBeVisible();
  await page.waitForTimeout(600);
  // Theirs and the dots if there was time to draw them before the answer came, and the answer.
  const count = await moved(page);
  expect(count).toBeGreaterThanOrEqual(1);
  expect(count).toBeLessThanOrEqual(3);
  await page.reload();
  await expect(page.getByText("not confirmed yet").first()).toBeVisible();
  await page.waitForTimeout(600);
  expect(await moved(page)).toBe(0);
});

test("nothing moves for someone who asked for less motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("http://chat.localhost:4390");
  const heading = page.getByRole("heading", { name: "Which parts" });
  await expect(heading).toBeVisible();
  const length = await heading.evaluate((node) => getComputedStyle(node).animationDuration);
  expect(parseFloat(length)).toBeLessThan(0.001);
});
