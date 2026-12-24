import { api, CHAT, expect, newOrder, test } from "./shop";

type Order = { id: string; version: number; token: string; due_paise: number; bill_no: string };
const read = async (id: string) => (await api<{ order: Order }>("GET", `orders/${id}`)).order;

/** An approved order, paid in cash if asked. */
const approved = async (paid: boolean) => {
  const { id } = await newOrder([["HRN-12-L", 2]]);
  await api("POST", `orders/${id}/approve`, { version: (await read(id)).version });
  if (paid) await api("POST", `orders/${id}/paid`, { method: "cash" });
  return read(id);
};

test("the customer sees a total before paying, and the bill afterwards", async ({ page }) => {
  const order = await approved(false);
  await page.goto(`${CHAT}/bill/${order.token}`);
  await expect(page.getByRole("heading", { name: /^To pay/ })).toContainText("₹440");
  const parts = page.getByRole("region", { name: "Order" });
  await expect(parts).toContainText("2 at ₹220.00");
  await expect(parts).toContainText("₹440.00");
  await api("POST", `orders/${order.id}/paid`, { method: "cash" });
  await page.reload();
  await expect(page.getByRole("heading", { name: /^Paid/ })).toBeVisible();
  const bill = page.getByRole("article");
  await expect(bill).toContainText("2 pieces");
  await expect(bill).toContainText("Rupees four hundred forty only");
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    const wide = await page.getByRole("main").evaluate((m) => m.scrollWidth - m.clientWidth);
    expect(wide, `${width} px`).toBeLessThanOrEqual(0);
    await expect(page.getByRole("link", { name: "Download the bill (PDF)" })).toBeInViewport();
  }
});

test("a cancelled order shows its credit note, with the first bill a tap away", async ({
  page,
}) => {
  const order = await approved(true);
  await api("POST", `orders/${order.id}/cancel`, {
    version: order.version,
    reason: "Changed their mind",
  });
  await page.goto(`${CHAT}/bill/${order.token}`);
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article")).toContainText("Credit Note");
  await page.getByRole("button", { name: "First bill" }).click();
  await expect(page.getByRole("article")).toContainText(order.bill_no);
  await expect(page.getByRole("article")).not.toContainText("Credit Note");
});

test("a saved bill opens in place, and the next one is a key away", async ({ staff }) => {
  const first = await approved(true);
  const second = await approved(true);
  await staff.goto("/shop/bills");
  await staff.getByRole("button", { name: second.bill_no }).click();
  const box = staff.getByRole("dialog");
  await expect(box.getByRole("article")).toContainText(second.bill_no);
  // Other tests make bills too, so the older one may be a few steps on.
  await expect(async () => {
    await staff.keyboard.press("ArrowRight");
    await expect(box.getByRole("article")).toContainText(first.bill_no, { timeout: 200 });
  }).toPass();
  const saved = staff.waitForEvent("download");
  await box.getByRole("link", { name: "PDF" }).click();
  expect((await saved).suggestedFilename()).toBe(`${first.bill_no.replaceAll("/", "-")}.pdf`);
  await staff.keyboard.press("Escape");
  await expect(box).toHaveCount(0);
  await staff.goto(`/shop?order=${first.id}`);
  await staff.getByRole("button", { name: "Open bill" }).click();
  await expect(box.getByRole("article")).toContainText(first.bill_no);
});

test("printing a bill loads the PDF itself", async ({ staff }) => {
  const order = await approved(true);
  await staff.goto("/shop/bills");
  await staff.getByRole("button", { name: order.bill_no }).click();
  const file = staff.waitForResponse((answer) => answer.url().endsWith(`${order.id}/bill.pdf`));
  await staff.getByRole("button", { name: "Print" }).click();
  expect((await file).headers()["content-type"]).toBe("application/pdf");
  await expect(staff.locator("iframe[src^=blob]")).toHaveCount(1);
  // With room, the bill has the shape of an A4 page.
  const page = (await staff.getByRole("article").locator("> div").boundingBox())!;
  expect(page.height / page.width).toBeCloseTo(297 / 210, 1);
  await expect(staff.getByText("The bill didn't load")).toHaveCount(0);
});

test("the list of states opens under its box and scrolls", async ({ staff }) => {
  await staff.goto("/shop/billing");
  const box = staff.getByRole("combobox", { name: "State" });
  // While the list is open, the rest of the page is hidden from the helper that finds it.
  await box.scrollIntoViewIfNeeded();
  const under = (await box.boundingBox())!;
  await box.click();
  // It slides into place, so this looks until it has settled.
  await expect(async () => {
    const list = (await staff.getByRole("listbox").boundingBox())!;
    expect(list.height).toBeLessThanOrEqual(330);
    const below = list.y > under.y;
    const apart = below ? list.y - under.y - under.height : under.y - list.y - list.height;
    expect(apart).toBeGreaterThanOrEqual(0);
    expect(apart).toBeLessThan(12);
  }).toPass({ timeout: 10_000 });
  await staff.getByRole("option", { name: "Kerala" }).click();
  await expect(box).toContainText("Kerala");
});
