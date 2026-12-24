import type { Metadata } from "next";
import { Bill } from "@/components/Bill";
import { ChatLine } from "@/components/ChatLine";
import { Logo } from "@/components/Logo";
import { LoginForm } from "@/components/LoginForm";
import { ThemeButton } from "@/components/ThemeButton";
import type { Slip } from "@/lib/api";
import { CHAT_URL } from "@/lib/site";

export const metadata: Metadata = { title: "Staff sign in", robots: { index: false } };

const line = (id: string, name: string, qty: number, price: number) => ({
  id,
  name,
  qty,
  short: false,
  settled: true,
  unit_price_paise: price,
  line_total_paise: price * qty,
});
const EXAMPLE: Slip = {
  order_no: 1042,
  token: null,
  pay_state: null,
  paid_paise: 0,
  due_paise: 0,
  bill_no: null,
  says_paid: false,
  cancel_asked: false,
  handed_over: false,
  ready: false,
  discount_paise: 0,
  delivery_paise: 0,
  address: null,
  parcel: null,
  status: "confirmed",
  created_at: "2026-01-01T00:00:00Z",
  lines: [
    line("a", "Rear Brake Shoe - Honda Activa 6G", 2, 24000),
    line("b", "Horn 12V - Honda Activa 6G", 1, 22000),
  ],
};

export default async function Page(props: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await props.searchParams;
  // Only our own shop pages, so a link can't send someone elsewhere after signing in.
  const to = typeof next === "string" && /^\/shop(?:[/?]|$)/.test(next) ? next : "/shop";
  return (
    <div className="grid min-h-dvh bg-card lg:grid-cols-2">
      <div className="flex flex-col p-6 sm:p-8">
        <header className="flex items-center justify-between">
          <p className="flex items-center gap-2.5 text-[0.9375rem] font-semibold">
            <Logo className="size-8" />
            Parts Desk
          </p>
          <ThemeButton className="text-muted-foreground" />
        </header>
        <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12">
          <h1 className="text-3xl font-semibold tracking-tight">Staff sign in</h1>
          <p className="mt-2 text-[0.9375rem] text-muted-foreground">
            Check orders, stock and prices for the shop.
          </p>
          <LoginForm to={to} />
        </main>
        <p className="text-center text-muted-foreground">
          Here to order parts?{" "}
          <a
            href={CHAT_URL}
            className="rounded-sm font-medium text-foreground underline decoration-input underline-offset-4 outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            Open the customer chat
          </a>
        </p>
      </div>
      <div
        aria-hidden="true"
        className="thread hidden items-center justify-center border-l p-10 lg:flex"
      >
        <div className="w-full max-w-md space-y-3">
          <ChatLine text="ஆக்டிவா பின் பிரேக் ஷூ ரெண்டு, ஹாரன் ஒன்று" mine read />
          <ChatLine text="ஆர்டர் #1042 உறுதி செய்யப்பட்டது." mine={false} read />
          <Bill slip={EXAMPLE} />
        </div>
      </div>
    </div>
  );
}
