import type { Locator } from "@playwright/test";
import { expect, newOrder, test } from "./shop";

const box = async (place: Locator) => (await place.boundingBox())!;

for (const [width, height] of [
  [1280, 720],
  [1366, 768],
  [1440, 900],
  [2020, 1130],
]) {
  test(`the bars of the columns line up at ${width} px`, async ({ staff }) => {
    const order = await newOrder();
    await staff.setViewportSize({ width, height });
    await staff.goto(`/shop?order=${order.id}`);
    const sheet = staff.getByRole("article", { name: `Order ${order.order_no}` });
    await expect(sheet).toBeVisible();
    // Wait for the entry animations, which move things by a few pixels.
    await staff.waitForTimeout(500);

    const list = staff.getByRole("region", { name: "Orders", exact: true });
    const side = staff.getByRole("complementary", { name: "Messages and history" });
    // Smaller screens show the chat in place of the order.
    expect(await side.isVisible()).toBe(width >= 1440);
    const top = [
      list.getByRole("searchbox").locator("xpath=ancestor::div[1]"),
      staff.getByRole("heading", { name: `Order ${order.order_no}` }).locator("xpath=../.."),
      ...(width >= 1440 ? [side.getByRole("group", { name: "Show" })] : []),
    ];
    const lines = await Promise.all(top.map(box));
    expect(new Set(lines.map((bar) => Math.round(bar.y + bar.height))).size).toBe(1);

    const footer = staff.locator("main footer");
    const low = await Promise.all([footer, staff.getByLabel("Pages of orders")].map(box));
    expect(new Set(low.map((bar) => Math.round(bar.y))).size).toBe(1);

    // The buttons end where the card above them ends, and the order's title starts where it starts.
    const card = await box(sheet.getByRole("list").first().locator("xpath=.."));
    const approve = await box(footer.getByRole("button", { name: /^Approve/ }));
    const title = await box(staff.getByRole("heading", { name: `Order ${order.order_no}` }));
    expect(Math.abs(approve.x + approve.width - card.x - card.width)).toBeLessThan(1);
    expect(Math.abs(title.x - card.x)).toBeLessThan(1);
  });
}
