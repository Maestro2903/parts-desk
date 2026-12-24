import { test as base, expect, type Page } from "@playwright/test";

export const CHAT = "http://chat.localhost:4390";
const API = "http://127.0.0.1:8090/api/staff/";
const PASSWORD = "test-staff";

type Order = {
  id: string;
  order_no: number;
  version: number;
  status: string;
  token: string;
  total_paise: number;
  lines: { id: string; qty: number }[];
};
export type Part = {
  id: string;
  sku: string;
  name: string;
  price_paise: number;
  stock_qty: number;
};

/** The backend as the owner, to set a test up or to be someone else at the same time. */
export const api = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
  const answer = await fetch(API + path, {
    method,
    headers: { authorization: `Bearer ${PASSWORD}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!answer.ok) throw new Error(`${method} ${path}: ${answer.status} ${await answer.text()}`);
  return (await answer.json()) as T;
};

export const say = async (page: Page, text: string) => {
  const box = page.getByRole("textbox", { name: "Message", exact: true });
  await box.fill(text);
  await box.press("Enter");
};

/** An order from a new customer, with nobody's chat open. */
export const newOrder = async (parts: [string, number][] = [["HRN-12-L", 1]]) => {
  const { parts: all } = await api<{ parts: Part[] }>("GET", "parts");
  const made = await api<{ order: Order } & Order>("POST", "orders", {
    id: crypto.randomUUID(),
    name: `Customer ${crypto.randomUUID().slice(0, 8)}`,
    phone: phone(),
    lines: parts.map(([sku, qty]) => ({ part_id: all.find((p) => p.sku === sku)!.id, qty })),
  });
  return made.order ?? made;
};
export const phone = () => `9${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`;

type Shop = {
  staff: Page;
  /** Signs a new customer in to the chat. */
  customer: (page: Page, number?: string) => Promise<void>;
};

export const test = base.extend<Shop & { clean: void }>({
  // No page may throw, or get an answer that means the server broke.
  clean: [
    async ({ context }, use) => {
      const broken: string[] = [];
      context.on("weberror", (error) => broken.push(error.error().message));
      context.on("response", (answer) => {
        if (answer.status() >= 500) broken.push(`${answer.status()} ${answer.url()}`);
      });
      await use();
      expect(broken).toEqual([]);
    },
    { auto: true },
  ],
  staff: async ({ page }, use) => {
    await page.goto("/login");
    await page.getByLabel("Login ID").fill("owner");
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/shop/);
    await use(page);
  },
  customer: async ({}, use) => {
    await use(async (page, number = phone()) => {
      await page.goto(CHAT);
      await page.getByLabel("Name", { exact: true }).fill("Ravi");
      await page.getByLabel("Phone number").fill(number);
      await page.keyboard.press("Enter");
      const shown = page.getByText("Your code is");
      const code = (await shown.innerText()).match(/\d{6}/)![0];
      await page.getByPlaceholder("6 digits").pressSequentially(code);
      await expect(page.getByRole("textbox", { name: "Message", exact: true })).toBeVisible();
    });
  },
});
export { expect };
