import type { Page } from "@playwright/test";
import { expect, newOrder, test } from "./shop";

/** How far the sliding highlight is from the chosen button, and how solid it is. */
const highlight = (page: Page, group: string) =>
  page.getByRole("group", { name: group }).evaluate((node) => {
    const chosen = node.querySelector('[aria-pressed="true"]')!.getBoundingClientRect();
    const mark = node.querySelector<HTMLElement>(":scope > span[aria-hidden]")!;
    const at = mark.getBoundingClientRect();
    return {
      off: Math.round(Math.abs(at.left - chosen.left) + Math.abs(at.width - chosen.width)),
      shown: mark.style.opacity,
    };
  });

for (const width of [390, 1440]) {
  test(`the highlight ends up on the chosen tab at ${width} px`, async ({ staff }) => {
    await staff.setViewportSize({ width, height: 850 });
    const pages = [
      ["/shop", "Show orders", "Confirmed"],
      ["/shop/stock", "Stock level", "Out of stock"],
      ["/shop/payments", "Show payments", "Refunds"],
      ["/shop/overview", "Days to show", "30 days"],
      ["/shop/hsn", "Show", "Find a code"],
    ];
    for (const [path, group, tab] of pages) {
      await staff.goto(path);
      const bar = staff.getByRole("group", { name: group, exact: true });
      await bar.getByRole("button", { name: tab }).click();
      await expect(bar.getByRole("button", { name: tab })).toHaveAttribute("aria-pressed", "true");
      await expect
        .poll(() => highlight(staff, group), { message: path })
        .toEqual({
          off: 0,
          shown: "1",
        });
    }
  });
}

test("the menu highlight follows the page", async ({ staff }) => {
  await staff.setViewportSize({ width: 1440, height: 900 });
  const menu = staff.getByRole("navigation", { name: "Main" }).first();
  for (const name of ["Stock", "Team", "Orders"]) {
    const link = menu.getByRole("link", { name: new RegExp(`^${name}`) });
    await link.click();
    await expect(link).toHaveAttribute("aria-current", "page");
    await expect
      .poll(async () => {
        const mark = await menu.locator(":scope > span").boundingBox();
        const at = await link.boundingBox();
        return Math.round(Math.abs(mark!.y - at!.y) + Math.abs(mark!.height - at!.height));
      })
      .toBe(0);
  }
});

test("an approved order leaves the list, and the next one opens", async ({ staff }) => {
  const [first, second] = [await newOrder(), await newOrder()];
  await staff.goto(`/shop?order=${second.id}`);
  const row = (id: string) => staff.locator(`[data-order="${id}"]`);
  await expect(row(second.id)).toBeVisible();
  await staff.getByRole("button", { name: /^Approve/ }).click();
  await staff.getByRole("button", { name: "Next order" }).click();
  await expect(staff.getByRole("button", { name: /^Approve/ })).toBeEnabled();
  await staff.getByRole("button", { name: /^To approve/ }).click();
  await expect(row(second.id)).toHaveCount(0);
  await expect(row(first.id)).toBeVisible();
});

test("the focus ring shows for the keyboard only, and never touches the underline", async ({
  staff,
}) => {
  await staff.goto("/shop");
  const tabs = staff.getByRole("group", { name: "Show orders" });
  const tab = tabs.getByRole("button", { name: /^Confirmed/ });
  const ring = () => tab.evaluate((node) => getComputedStyle(node, "::before").boxShadow);
  // The buttons can be seen a moment before the page listens to the mouse.
  await expect(async () => {
    await tab.click();
    expect(await staff.evaluate(() => "mouse" in document.documentElement.dataset)).toBe(true);
  }).toPass();
  await staff.keyboard.press("Shift");
  await expect.poll(ring).toBe("none");
  await staff.keyboard.press("Tab");
  await staff.keyboard.press("Shift+Tab");
  await expect(tab).toBeFocused();
  await expect.poll(ring).toContain("2px");
  // The ring is 2 px wide and the underline 2 px thick, so more than 4 px keeps them apart.
  const gap = await tab.evaluate((node) => parseFloat(getComputedStyle(node, "::before").bottom));
  expect(gap).toBeGreaterThan(4);
});
