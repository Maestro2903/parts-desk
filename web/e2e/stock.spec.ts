import { readFile } from "node:fs/promises";
import { api, expect, test, type Part } from "./shop";

const partNamed = async (start: string) =>
  (await api<{ parts: Part[] }>("GET", "parts")).parts.find((p) => p.sku.startsWith(start))!;

test("the downloaded list can be uploaded again unchanged", async ({ staff }, info) => {
  // Tests that run at the same time can change a part between the two steps, so it may try again.
  await expect(async () => {
    await staff.goto("/shop/stock");
    const waiting = staff.waitForEvent("download");
    await staff.getByRole("button", { name: "Download" }).click();
    const path = info.outputPath("stock.csv");
    await (await waiting).saveAs(path);
    expect((await readFile(path, "utf8")).split("\n").length).toBeGreaterThan(100);
    await staff.getByRole("button", { name: "Upload" }).click();
    await staff.locator("input[type=file][accept*=csv]").setInputFiles(path);
    const dialog = staff.getByRole("dialog");
    await expect(dialog).toContainText("Everything in the file matches", { timeout: 2000 });
  }).toPass({ timeout: 20_000 });
});

test("editing a part leaves someone else's new price alone", async ({ staff }) => {
  const part = await partNamed("PLG-IRD");
  await staff.goto(`/shop/stock?part=${part.id}`);
  await staff.getByRole("button", { name: /^Edit/ }).first().click();
  await api("PATCH", `parts/${part.id}`, { price_paise: 60000 });
  await staff.getByRole("dialog").getByLabel("Shelf").fill("Z9");
  await staff.getByRole("dialog").getByRole("button", { name: /^Save/ }).last().click();
  await expect
    .poll(async () => await partNamed("PLG-IRD"))
    .toMatchObject({ price_paise: 60000, location: "Z9" });
});

test("closing a dialog puts the keyboard back where it was", async ({ staff }) => {
  await staff.goto("/shop/stock");
  const button = staff.getByRole("button", { name: "Upload" });
  await button.focus();
  await staff.keyboard.press("Enter");
  await expect(staff.getByRole("dialog")).toBeVisible();
  await staff.keyboard.press("Escape");
  await expect(button).toBeFocused();
});

test("the search box keeps every letter of fast typing", async ({ staff }) => {
  await staff.goto("/shop/stock");
  const box = staff.getByLabel("Search by part, bike or number");
  await box.pressSequentially("brake shoe activa", { delay: 0 });
  await expect(staff).toHaveURL(/q=brake/);
  await expect(box).toHaveValue("brake shoe activa");
});

test("a count is never cut short, and the message has the real one", async ({ staff }) => {
  const part = await partNamed("BLB-LED");
  await staff.goto(`/shop/stock?part=${part.id}`);
  const box = staff.getByPlaceholder("How many");
  await box.fill("100000");
  await expect(staff.getByRole("button", { name: "Save stock" })).toBeDisabled();
  await api("PATCH", `parts/${part.id}`, { stock_qty: 7 });
  await box.fill("5");
  await staff.getByRole("button", { name: "Save stock" }).click();
  await expect(staff.getByText("12 in stock now").first()).toBeVisible();
});
