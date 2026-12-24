import type { Role } from "@/lib/api";

/** What each role is called, and what it can do in plain words. */
export const ROLES: Record<Role, { label: string; does: string }> = {
  owner: { label: "Owner", does: "Everything, including the team and bill setup." },
  manager: {
    label: "Manager",
    does: "Everything except the team and bill setup. Can give discounts, cancel and refund.",
  },
  counter: {
    label: "Counter",
    does: "Takes and approves orders, writes to customers, takes payments and hands over parts.",
  },
  stock: {
    label: "Stockroom",
    does: "Packs and hands over orders, and counts stock. Can't approve orders or take money.",
  },
};
