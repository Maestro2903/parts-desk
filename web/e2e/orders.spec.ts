import { api, expect, newOrder, phone, say, test, type Part } from "./shop";

const stepper = "Quantity";

test("approving waits for the quantity that was just typed", async ({ staff }) => {
  const order = await newOrder();
  await staff.goto(`/shop?order=${order.id}`);
  const box = staff.getByRole("textbox", { name: stepper }).first();
  await box.fill("3");
  await staff.keyboard.press("ControlOrMeta+Enter");
  await staff.getByRole("button", { name: /^Approve/ }).click();
  await expect
    .poll(async () => (await api<{ order: typeof order }>("GET", `orders/${order.id}`)).order)
    .toMatchObject({ status: "confirmed", lines: [{ qty: 3 }] });
});

test("an empty quantity goes back to the old one", async ({ staff }) => {
  const order = await newOrder([["HRN-12-L", 2]]);
  await staff.goto(`/shop?order=${order.id}`);
  const box = staff.getByRole("textbox", { name: stepper }).first();
  await box.fill("");
  await expect(staff.getByRole("button", { name: /^Approve/ })).toBeDisabled();
  await box.blur();
  await expect(box).toHaveValue("2");
  await expect(staff.getByRole("button", { name: /^Approve/ })).toBeEnabled();
});

test("a paid order isn't listed as part paid", async ({ staff }) => {
  const order = await newOrder();
  await api("POST", `orders/${order.id}/approve`, { version: order.version });
  await api("POST", `orders/${order.id}/paid`, { method: "cash" });
  await staff.goto(`/shop?order=${order.id}`);
  const row = staff.locator("[data-order]").filter({ hasText: String(order.order_no) });
  await expect(row).toContainText("Paid");
  await expect(row).not.toContainText("Part paid");
});

test("a courier parcel can be sent after typing a wrong vehicle number", async ({ staff }) => {
  const order = await newOrder();
  await api("POST", `orders/${order.id}/approve`, { version: order.version });
  await api("PUT", `orders/${order.id}/send-to`, {
    name: "Priya Kumar",
    phone: "9876500001",
    address: "12 Lake View Street",
    place: "Madurai",
    pincode: "625001",
    state: "33",
  });
  await staff.goto(`/shop?order=${order.id}`);
  await staff.getByRole("button", { name: /^Send it/ }).click();
  await staff.getByRole("radio", { name: /Our own|own/i }).check();
  await staff.getByLabel("Vehicle number").fill("nonsense");
  await staff.getByRole("radio", { name: /Courier/ }).check();
  await staff.getByLabel("Courier", { exact: true }).last().fill("DTDC");
  await staff
    .getByRole("button", { name: /^(Mark as sent|Send|Sent)/ })
    .last()
    .click();
  await expect
    .poll(async () => {
      const { order: now } = await api<{ order: { shipment: { carrier: string } | null } }>(
        "GET",
        `orders/${order.id}`,
      );
      return now.shipment?.carrier;
    })
    .toBe("DTDC");
});

test("a big payment doesn't promise a bill that needs an address", async ({ staff }) => {
  const setup = await api<{ profile: object }>("GET", "billing");
  const { parts } = await api<{ parts: Part[] }>("GET", "parts");
  const tyre = parts.find((part) => part.sku.startsWith("TYR"))!;
  await api("PATCH", `parts/${tyre.id}`, { stock_qty: 500 });
  await api("PUT", "billing", {
    ...setup.profile,
    address: "1 Test Road, Chennai",
    tax_mode: "composition",
    gstin: "33AAPFU0939F1Z2",
  });
  const order = await newOrder([[tyre.sku, 60]]);
  await api("POST", `orders/${order.id}/approve`, { version: order.version });
  await staff.goto(`/shop?order=${order.id}`);
  await expect(staff.getByText("No bill yet.")).toBeVisible();
});

test("opening another order shows only that customer's messages", async ({ staff }) => {
  const made = [];
  for (const qty of [2, 3, 4]) made.push({ qty, order: await newOrder([["HRN-12-L", qty]]) });
  await staff.setViewportSize({ width: 1440, height: 900 });
  await staff.goto("/shop");
  const side = staff.getByRole("complementary", { name: "Messages and history" });
  for (const { qty, order } of [...made, ...made]) {
    await staff.locator(`[data-order="${order.id}"]`).click();
    await expect(staff.getByRole("heading", { name: `Order ${order.order_no}` })).toBeVisible();
    await expect(side.locator(".thread")).toHaveCount(1);
    await expect(side.locator(".thread")).toContainText(`${qty} x Horn 12V`);
  }
});

test("a long chat still scrolls to a message that was just sent", async ({
  staff,
  page,
  customer,
}) => {
  test.setTimeout(60_000);
  const chat = await page.context().newPage();
  const number = phone();
  await customer(chat, number);
  await say(chat, "activa horn 2");
  await expect(chat.getByText("not confirmed yet").first()).toBeVisible();
  const { orders } = await api<{ orders: { id: string }[] }>("GET", `orders?search=${number}`);
  const write = (text: string) =>
    api("POST", `orders/${orders[0].id}/message`, { id: crypto.randomUUID(), text });
  // The backend sends the latest 60 messages, so from here on the count stays the same.
  for (let i = 0; i < 60; i++) await write(`Message ${i}`);
  await staff.setViewportSize({ width: 1440, height: 900 });
  await staff.goto(`/shop?order=${orders[0].id}`);
  const side = staff.getByRole("complementary", { name: "Messages and history" });
  await expect(side.getByText("Message 59")).toBeInViewport();
  await side.getByPlaceholder("Write to the customer").fill("The newest one");
  await staff.keyboard.press("Enter");
  await expect(side.locator(".thread").getByText("The newest one")).toBeInViewport({ ratio: 1 });
});

test("approve and decline line up, and approving shows progress", async ({ staff }) => {
  const order = await newOrder();
  await staff.goto(`/shop?order=${order.id}`);
  const approve = staff.getByRole("button", { name: /^Approve/ });
  const decline = staff.getByRole("button", { name: "Decline", exact: true });
  await expect(approve).toBeEnabled();
  for (const width of [390, 1440]) {
    await staff.setViewportSize({ width, height: 844 });
    const [one, two] = [(await approve.boundingBox())!, (await decline.boundingBox())!];
    expect(two.y).toBeCloseTo(one.y, 1);
    expect(two.height).toBeCloseTo(one.height, 1);
    expect(two.width).toBeCloseTo(one.width, 1);
    // The border is drawn inside, so it adds nothing to the height.
    expect(await decline.evaluate((b) => getComputedStyle(b).boxShadow)).toMatch(/1px inset/);
  }
  await decline.hover();
  await expect(staff.getByRole("tooltip")).toHaveText("Press D");
  await approve.hover();
  await expect(
    staff.getByRole("tooltip").filter({ hasText: /^Press (⌘|Ctrl) Enter$/ }),
  ).toHaveCount(1);
  await expect(staff.getByRole("tooltip").filter({ hasText: "Press D" })).toHaveCount(0);
  const before = (await approve.boundingBox())!.width;
  let answer = () => {};
  const wait = new Promise<void>((done) => (answer = done));
  await staff.route("**/approve", async (route) => {
    await wait;
    await route.continue();
  });
  await staff.keyboard.press("ControlOrMeta+Enter");
  await expect(approve).toHaveAttribute("aria-busy", "true");
  await expect(approve).toBeDisabled();
  expect((await approve.boundingBox())!.width).toBeCloseTo(before, 1);
  answer();
  await expect(approve).toHaveCount(0);
});
