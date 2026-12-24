import { api, expect, newOrder, test, type Part } from "./shop";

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
