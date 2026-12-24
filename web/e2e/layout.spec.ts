import { api, CHAT, expect, say, test, type Part } from "./shop";

const SIZES = [
  ["small phone", 320, 568],
  ["phone", 390, 844],
  ["phone on its side", 844, 390],
  ["tablet", 768, 1024],
  ["small laptop", 1024, 768],
  ["laptop", 1440, 900],
  ["wide screen", 2560, 1440],
] as const;

for (const [name, width, height] of SIZES) {
  test(`the chat fits a ${name}`, async ({ page, customer }) => {
    await page.setViewportSize({ width, height });
    const fits = () =>
      page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    await page.goto(CHAT);
    await expect(page.getByRole("button", { name: "Get code" })).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("heading", { name: "Which parts" })).toBeInViewport({ ratio: 1 });
    const shop = page.getByRole("heading", { name: "Parts Desk" });
    expect(await shop.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    expect(await fits()).toBe(true);
    await customer(page);
    await say(page, "jupiter side mirror 2, activa horn 1");
    await expect(page.getByRole("log").getByRole("button").first()).toBeVisible();
    const box = page.getByRole("textbox", { name: "Message", exact: true });
    await expect(box).toBeInViewport({ ratio: 1 });
    expect(await fits()).toBe(true);
    // Lines stay short enough to read, however wide the screen is.
    expect((await box.boundingBox())!.width).toBeLessThan(740);

    const beside = page.getByRole("complementary");
    if (width >= 1024) return expect(beside).toBeVisible();
    await expect(beside).toBeHidden();
    await page.getByRole("button", { name: "Parts", exact: true }).click();
    const sheet = page.getByRole("dialog");
    await sheet.getByRole("button", { name: /^Add / }).first().click();
    await expect(sheet.getByRole("button", { name: "Continue with 1 part" })).toBeInViewport();
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(sheet).toBeHidden();
  });
}

test("parts say when few or none are left", async ({ page }) => {
  const { parts } = await api<{ parts: Part[] }>("GET", "parts");
  const [few, none, plenty] = parts.filter((part) => part.sku.startsWith("CLP"));
  await api("PATCH", `parts/${few.id}`, { stock_qty: 2 });
  await api("PATCH", `parts/${none.id}`, { stock_qty: 0 });
  await api("PATCH", `parts/${plenty.id}`, { stock_qty: 40 });
  await page.goto(CHAT);
  const row = (part: Part) =>
    page.getByRole("listitem").filter({
      has: page.getByRole("button", { name: `Add ${part.name}`, exact: true }),
    });
  await expect(row(few)).toContainText("Only 2 left");
  await expect(row(none)).toContainText("Out of stock");
  await expect(row(plenty)).toContainText("In stock");
});

test("picking a part again adds one more, and it can be taken off", async ({ page, customer }) => {
  await customer(page);
  const list = page.getByRole("complementary");
  const add = list.getByRole("button", { name: /^Add / }).first();
  const name = (await add.getAttribute("aria-label"))!.slice(4);
  const box = page.getByRole("textbox", { name: "Message", exact: true });
  await box.fill("for tomorrow");
  await add.click();
  await add.click();
  await expect(box).toHaveValue(`for tomorrow\n${name} x 2`);
  await list.getByRole("button", { name: `One less ${name}` }).click();
  await list.getByRole("button", { name: `One less ${name}` }).click();
  await expect(box).toHaveValue("for tomorrow");
  await expect(add).toBeFocused();
});

test("a drawer goes away when the screen gets wide enough for the panel", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto(CHAT);
  await page.getByRole("button", { name: "Parts", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("complementary")).toBeVisible();
});
