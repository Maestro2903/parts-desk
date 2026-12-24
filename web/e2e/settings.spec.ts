import { expect, test } from "./shop";

test("the menu fills in after a failed first try", async ({ staff }) => {
  let failed = false;
  await staff.route("**/api/staff/me", (route) => {
    if (failed) return route.continue();
    failed = true;
    return route.fulfill({ status: 429, json: { detail: "Wait" } });
  });
  await staff.goto("/shop/stock");
  // Only shown once the app knows who is signed in.
  await expect(staff.getByRole("button", { name: "Upload" })).toBeVisible();
  expect(failed).toBe(true);
});

test("bill setup asks before it loses changes", async ({ staff }) => {
  await staff.goto("/shop/billing");
  const town = staff.getByLabel("Town or city");
  await town.fill("Salem");
  const asked = staff.waitForEvent("dialog", { timeout: 3000 });
  void asked.then((dialog) => dialog.dismiss()).catch(() => undefined);
  await staff.getByRole("link", { name: "Stock" }).first().click();
  expect((await asked).message()).toContain("without saving");
  await expect(town).toHaveValue("Salem");
  staff.once("dialog", (dialog) => void dialog.accept());
  await staff.getByRole("link", { name: "Stock" }).first().click();
  await expect(staff).toHaveURL(/stock/);
});

test("a refused bill setup says why where it can be seen", async ({ staff }) => {
  await staff.goto("/shop/billing");
  await staff.getByLabel("UPI ID").fill("wrong");
  await staff.getByRole("button", { name: "Save", exact: true }).click();
  await expect(staff.locator("[data-sonner-toast]")).toContainText("UPI");
});
