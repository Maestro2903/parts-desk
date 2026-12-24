import { api, CHAT, expect, phone, say, test } from "./shop";

const latest = async (search: string) => {
  const { orders } = await api<{ orders: { id: string }[] }>(
    "GET",
    `orders?status=awaiting_approval&search=${search}`,
  );
  return (
    await api<{ order: { id: string; version: number; order_no: number; token: string } }>(
      "GET",
      `orders/${orders[0].id}`,
    )
  ).order;
};

test("an order goes from the chat to the shop and back", async ({ page, customer, staff }) => {
  const chat = await staff.context().newPage();
  const number = phone();
  await customer(chat, number);
  await say(chat, "activa horn 2");
  await expect(chat.getByText("not confirmed yet").first()).toBeVisible();
  const order = await latest(number);
  await page.goto(`/shop?order=${order.id}`);
  await page.getByRole("button", { name: /^Approve/ }).click();
  await expect(chat.getByRole("link", { name: "Pay now" }).first()).toBeVisible({
    timeout: 15_000,
  });
});

test("many parts from the list fit in one message", async ({ page, customer }) => {
  test.slow(); // thirty clicks take GitHub's machine most of the usual half minute
  await customer(page);
  const parts = page.getByRole("complementary").getByRole("button", { name: /^Add / });
  for (let i = 0; i < 30; i++) await parts.nth(i).click();
  await page.getByRole("textbox", { name: "Message", exact: true }).press("Enter");
  await expect(page.getByText("not confirmed yet").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("isn't answering")).toHaveCount(0);
});

test("a message that is too long stays in the box", async ({ page, customer }) => {
  await customer(page);
  const box = page.getByRole("textbox", { name: "Message", exact: true });
  await box.evaluate((node: HTMLTextAreaElement) => {
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    set.call(node, "horn ".repeat(700));
    node.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await box.press("Enter");
  await expect(page.getByText("too long for one message")).toBeVisible();
  await expect(box).toHaveValue(/horn horn/);
});

test("two tabs never mix two customers", async ({ page, customer }) => {
  await customer(page);
  await say(page, "activa horn 1");
  await expect(page.getByText("not confirmed yet").first()).toBeVisible();
  const other = await page.context().newPage();
  await other.goto(CHAT);
  await other.getByRole("tab", { name: /Your orders/ }).click();
  await other.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to order" })).toBeVisible();
  await customer(other);
  await say(other, "hello");
  await expect(other.getByText(/Send the part name/).first()).toBeVisible();
  await expect(page.getByRole("log").getByText("activa horn 1")).toHaveCount(0);
});

test("signing out isn't undone by a late answer", async ({ page, customer }) => {
  await customer(page);
  await say(page, "activa horn 1");
  await expect(page.getByText("not confirmed yet").first()).toBeVisible();
  await page.route("**/api/chat/messages?*", async (route) => {
    const answer = await route.fetch();
    await new Promise((done) => setTimeout(done, 1500));
    await route.fulfill({ response: answer });
  });
  const late = page.waitForRequest("**/api/chat/messages?*");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await late;
  await page.getByRole("tab", { name: /Your orders/ }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForTimeout(2500);
  await expect(page.getByRole("heading", { name: "Sign in to order" })).toBeVisible();
});

test("a lost answer doesn't show the message twice", async ({ page, customer }) => {
  await customer(page);
  await page.route("**/api/chat/messages?*", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await route.fetch();
    await route.abort();
  });
  await say(page, "activa horn 1");
  await expect(page.getByText("not confirmed yet").first()).toBeVisible();
  await expect(page.getByRole("log").getByText("activa horn 1")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Send again" })).toHaveCount(0);
});

test("the right code still works after the chat failed to open", async ({ page }) => {
  await page.goto(CHAT);
  await page.getByLabel("Name", { exact: true }).fill("Ravi");
  await page.getByLabel("Phone number").fill(phone());
  await page.keyboard.press("Enter");
  const code = (await page.getByText("Your code is").innerText()).match(/\d{6}/)![0];
  await page.route("**/api/chat/messages?*", (route) => route.abort(), { times: 1 });
  await page.getByPlaceholder("6 digits").pressSequentially(code);
  await expect(page.getByText("Couldn't reach the shop")).toBeVisible();
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  const box = page.getByRole("textbox", { name: "Message", exact: true });
  await expect(box).toBeVisible();
  await expect(box).toBeFocused();
});

test("your orders shows the total with discount and delivery", async ({ page, customer }) => {
  const number = phone();
  await customer(page, number);
  await say(page, "activa horn 1");
  await expect(page.getByText("not confirmed yet").first()).toBeVisible();
  const order = await latest(number);
  const now = await api<{ total_paise: number }>("PUT", `orders/${order.id}/extras`, {
    version: order.version,
    discount_paise: 4000,
    delivery_paise: 10000,
  });
  await page.reload();
  await page.getByRole("tab", { name: /Your orders \(1\)/ }).click();
  await expect(page.getByRole("tabpanel")).toContainText(`₹${now.total_paise / 100}`);
});

test("a wrong phone on the address says so beside the form", async ({ page, customer }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  const number = phone();
  await customer(page, number);
  await say(page, "activa horn 1");
  await expect(page.getByText("not confirmed yet").first()).toBeVisible();
  let order = await latest(number);
  order = await api("PUT", `orders/${order.id}/extras`, {
    version: order.version,
    discount_paise: 0,
    delivery_paise: 10000,
  });
  await api("POST", `orders/${order.id}/approve`, { version: order.version });
  await page.goto(`${CHAT}/bill/${order.token}`);
  const form = page.getByRole("region", { name: "Delivery address" });
  await form.getByLabel("Name").fill("Priya");
  await form.getByLabel("Phone").fill("1234567890");
  await form.getByLabel("House, street and area").fill("12 Lake View Street");
  await form.getByLabel(/Town|City/).fill("Madurai");
  await form.getByLabel("PIN code").fill("625001");
  await form.getByRole("button", { name: /^Save/ }).click();
  await expect(form.getByRole("alert")).toContainText("10-digit");
  await expect(form.getByRole("alert")).toBeInViewport();
});
