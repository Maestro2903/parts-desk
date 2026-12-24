import { CHAT_URL } from "@/lib/site";

export type ChatMessage = {
  seq: number;
  external_id: string;
  direction: "in" | "out";
  kind: "text" | "voice" | "image" | "question" | "confirmation";
  body: string;
  options: string[];
  status: string;
  created_at: string;
  order_id: string | null;
  /** Written by a person at the shop, not the agent. */
  staff: string | null;
  /** There is a voice note or photo to open. */
  media: boolean;
};

export type SlipLine = {
  id: string;
  qty: number | null;
  name: string;
  short: boolean;
  settled: boolean;
  unit_price_paise: number | null;
  line_total_paise: number | null;
};

/** Where a parcel goes. */
export type SendTo = {
  name: string;
  phone: string;
  address: string;
  place: string;
  pincode: string;
  state: string;
};
export type SendBy = "post" | "courier" | "transport" | "own";
/** What the customer sees of a parcel. */
export type SentParcel = {
  method: SendBy;
  carrier: string;
  tracking_no: string;
  track_link: string | null;
  sent_at: string;
  delivered_at: string | null;
};
/** Null when they collect it. It can change until the parts leave. */
export type AskAddress = { now: SendTo | null; usual: SendTo | null; open: boolean };

export type Slip = {
  order_no: number;
  status: "collecting" | "awaiting_approval" | "confirmed" | "rejected" | "cancelled";
  created_at: string;
  lines: SlipLine[];
  /** Opens the payment page and the bill. Null until the shop approves. */
  token: string | null;
  pay_state: PayState | null;
  paid_paise: number;
  due_paise: number;
  bill_no: string | null;
  handed_over: boolean;
  says_paid: boolean;
  cancel_asked: boolean;
  ready: boolean;
  discount_paise: number;
  delivery_paise: number;
  address: AskAddress | null;
  parcel: SentParcel | null;
};

export type PayState = "unpaid" | "part" | "paid" | "refund_due" | "refunding" | "refunded";
export type PayMethod = "online" | "cash" | "upi" | "card" | "bank";
export type Payment = {
  id: string;
  method: PayMethod;
  amount_paise: number;
  status: "paid" | "refunding" | "refunded";
  note: string;
  refund_error: string | null;
  paid_at: string;
  refunded_at: string | null;
};
/** Something the customer did that staff should see. */
export type News =
  "replied" | "cancelled" | "cancel_asked" | "paid" | "says_paid" | "paid_late" | "paid_twice";
export type TaxMode = "none" | "regular" | "composition";
/** Everything printed on one bill. It never changes once made. */
export type BillData = {
  title: string;
  number: string;
  date: string;
  order_no: number;
  tax_mode: TaxMode;
  shop: {
    name: string;
    address: string;
    phone: string;
    email: string;
    gstin: string;
    footer: string;
    logo: string | null;
    state: string;
    state_code: string;
  };
  to: {
    name: string;
    phone: string;
    address: string;
    gstin: string;
    state: string;
    state_code: string;
  };
  lines: {
    name: string;
    qty: number;
    unit: string;
    price_paise: number;
    /** After the discount. */
    total_paise: number;
    discount_paise?: number;
    hsn: string;
    rate?: number;
  }[];
  taxable?: number;
  cgst?: number;
  sgst?: number;
  igst?: number;
  total_paise: number;
  against?: { number: string; date: string };
  /** The total in words, added when it is shown. */
  words?: string;
};
export type PayPage = {
  order_no: number;
  status: Slip["status"];
  language: "en" | "ta" | "hi";
  pay_state: PayState | null;
  total_paise: number;
  paid_paise: number;
  due_paise: number;
  shop: { name: string; phone: string; logo: string | null };
  lines: { name: string; qty: number; total_paise: number }[];
  discount_paise: number;
  delivery_paise: number;
  online: boolean;
  test: boolean;
  upi: string | null;
  upi_id: string | null;
  upi_qr: string | null;
  says_paid: boolean;
  ready: boolean;
  address: AskAddress | null;
  parcel: SentParcel | null;
  paid: { method: PayMethod; at: string } | null;
  bill: BillData | null;
  credit: BillData | null;
};
export type Profile = {
  name: string;
  address: string;
  state: string;
  phone: string;
  email: string;
  tax_mode: TaxMode;
  gstin: string;
  gst_rate: number;
  hsn: string;
  prefix: string;
  footer: string;
  upi_id: string;
  place: string;
  pincode: string;
  eway_limit_paise: number;
  logo: string | null;
};
export type BillSetup = {
  profile: Profile;
  sample: BillData;
  states: Record<string, string>;
  razorpay: { ready: boolean; test: boolean; webhook: string; secret: string };
};
export type BillTo = { name?: string; address?: string; gstin?: string; state?: string };
export type LedgerRow = {
  id: string;
  order_no: number;
  customer_name: string;
  total_paise: number;
  due_paise: number;
  /** Everything returned, or still to return. */
  returns_paise: number;
  approved_at: string;
  handed_over_at: string | null;
  method: PayMethod | null;
  paid_at: string | null;
  state: PayState;
  bill_no: string | null;
};
export type Ledger = {
  orders: LedgerRow[];
  total: number;
  totals: { unpaid: number; unpaid_paise: number; month_paise: number; refund_due: number };
};

/** Money is still owed on it. */
export const owing = (state: PayState | null) => state === "unpaid" || state === "part";

export type SavedBill = {
  id: string;
  order_id: string;
  order_no: number;
  kind: "bill" | "credit";
  number: string;
  customer_name: string;
  total_paise: number;
  created_at: string;
  data: BillData;
};

export type Conversation = {
  order_count: number;
  messages: ChatMessage[];
  orders: Record<string, Slip>;
  slip: Slip | null;
  phone: string;
  name: string;
};

export type Part = {
  id: string;
  sku: string;
  name: string;
  brand: string;
  category: Category;
  unit: string;
  price_paise: number;
  stock_qty: number;
  /** Kept for customers who were offered them. Only sent to staff, who see the whole shelf. */
  held?: number;
  min_stock: number;
  /** Changes with the photo. Null when there is none. */
  image: string | null;
  active: boolean;
  /** Only sent to signed-in staff. */
  location?: string;
  notes?: string;
  cost_paise?: number | null;
  hsn?: string | null;
  gst_rate?: number | null;
};

export type Category =
  "brakes" | "cables" | "engine" | "filters" | "drive" | "body" | "electrical" | "oils" | "tyres";

export type OrderStatus =
  "awaiting_approval" | "collecting" | "confirmed" | "rejected" | "cancelled";

export type QueueOrder = {
  id: string;
  order_no: number;
  customer_name: string;
  status: OrderStatus;
  needs_person: boolean;
  /** The customer answered staff, and nobody has opened the order since. */
  reply_waiting: boolean;
  news: News | null;
  payable: boolean;
  delivery: boolean;
  /** Sent, and not known to have arrived. */
  on_way: boolean;
  delivered: boolean;
  /** Set while an order waits for approval and stock matters. */
  stock: "short" | "asked" | "waiting" | "back" | null;
  ready: boolean;
  handed_over: boolean;
  unpaid: boolean;
  part_paid: boolean;
  total_paise: number;
  created_at: string;
  items: string[] | null;
};

export type Queue = {
  orders: QueueOrder[];
  total: number;
  counts: Partial<Record<OrderStatus, number>>;
  left: { to_give: number; on_way: number; unpaid: number; look: number; back: number };
  /** Orders in any tab whose customer answered staff, until someone opens them. */
  replied: { id: string; customer_name: string; news: News }[];
};

export type ShopLine = {
  id: string;
  raw_text: string;
  vehicle: string | null;
  part_id: string | null;
  sku: string | null;
  part_name: string | null;
  unit: string | null;
  stock_qty: number | null;
  /** Of those, kept for other customers. */
  held: number | null;
  qty: number | null;
  unit_price_paise: number | null;
  line_total_paise: number | null;
  match_method: string;
  candidates: { part_id: string; sku: string; name: string; score: number }[];
  stock_ok: boolean | null;
};

export type ShopOrder = {
  id: string;
  order_no: number;
  customer_name: string;
  /** "shop" when staff took the order in person. */
  channel: "web" | "whatsapp" | "shop";
  /** The key to the customer's payment page. */
  token: string;
  customer_phone: string | null;
  customer_note: string;
  /** False once WhatsApp's 24 hours are over. */
  can_write: boolean;
  /** What the agent asked and nobody has answered. */
  question: string | null;
  language: "en" | "ta" | "hi";
  status: OrderStatus;
  needs_person: boolean;
  notes: string[];
  total_paise: number;
  version: number;
  created_at: string;
  lines: ShopLine[];
  /** Approved since payments were added, so it can be paid and billed. */
  payable: boolean;
  pay_state: PayState | null;
  paid_paise: number;
  due_paise: number;
  payments: Payment[];
  bill_no: string | null;
  credit_no: string | null;
  /** The customer says they paid to the UPI ID, and nobody has checked yet. */
  says_paid: boolean;
  /** Why a bill can't be made yet. */
  bill_missing: string | null;
  /** What the customer was offered instead, until they answer or the stock comes. */
  offer: {
    status: "open" | "waiting";
    body: string;
    lines: OfferDraft["lines"];
    total_paise: number;
    created_at: string;
  } | null;
  /** The parts they were offered are kept until then. */
  held_until: string | null;
  discount_paise: number;
  delivery_paise: number;
  ready_at: string | null;
  handed_over_at: string | null;
  news: News | null;
  bill_to: BillTo;
  /** It goes to them, instead of them coming for it. */
  to_send: boolean;
  send_to: SendTo | null;
  /** Where their last order went. */
  usual_send_to: SendTo | null;
  shipment:
    | (Omit<SentParcel, "sent_at"> & {
        tracking_url: string;
        vehicle_no: string;
        transporter_id: string;
        distance_km: number | null;
        eway_no: string;
        eway_until: string | null;
        eway_by_carrier: boolean;
        sent_at: string | null;
        returned_at: string | null;
      })
    | null;
  /** `over` is worth more than the limit, `needed` leaves out the post. */
  eway: { limit_paise: number; inside: boolean; over: boolean; needed: boolean } | null;
  warnings: string[];
};

export type ShopMessage = ChatMessage & { about_this_order: boolean; problem: string | null };
export type OrderEvent = {
  id: number;
  action:
    | "submitted"
    | "flagged"
    | "edited"
    | "taken"
    | "offered"
    | "offer_yes"
    | "offer_wait"
    | "offer_stopped"
    | "approved"
    | "rejected"
    | "cancelled"
    | "taken_over"
    | "cancel_asked"
    | "kept"
    | "paid"
    | "says_paid"
    | "ready"
    | "handed_over"
    | "address"
    | "sent"
    | "delivered"
    | "came_back"
    | "refund_sent"
    | "refunded";
  actor: string;
  created_at: string;
  after: {
    reason?: string;
    total_paise?: number;
    carrier?: string;
    tracking_no?: string;
  } | null;
};
/** A quantity of 0 drops the line. */
export type OfferLine = { line_id: string; part_id: string; qty: number };
export type OfferDraft = {
  lines: (OfferLine & { name: string; instead_of: string | null; asked: number })[];
  total_paise: number;
  options: string[];
  body: string;
};
export type Role = "owner" | "manager" | "counter" | "stock";
export type Can =
  "sell" | "pack" | "take_money" | "refund" | "stock" | "parts" | "reports" | "setup";
export type Me = { name: string; login: string; role: Role; owner: boolean; can: Can[] };
export type Person = {
  id: string;
  name: string;
  login: string | null;
  role: Exclude<Role, "owner">;
  active: boolean;
  last_seen: string | null;
  /** False until they are given a password. */
  ready: boolean;
};
export type NewPassword = { name: string; login: string; password: string };
export type Range = 7 | 14 | 30;
export type Summary = {
  totals: {
    waiting: number;
    needs_look: number;
    unpaid: number;
    unpaid_paise: number;
    confirmed: number;
    confirmed_before: number;
    value_paise: number;
    value_before_paise: number;
    approve_seconds: number | null;
  };
  days: { day: string; confirmed: number; value_paise: number }[];
  top_parts: { id: string; name: string; category: Category; qty: number; value_paise: number }[];
  low_stock: { id: string; name: string; category: Category; stock_qty: number }[];
  languages: { language: "en" | "ta" | "hi"; n: number }[];
  has_samples: boolean;
  model: { calls: number; cost_usd: number; latency_ms: number; failed: number };
};
export type PartDetail = {
  part: Part;
  fits: string[];
  vehicles: string[];
  names: { id: number; alias: string; language: string }[];
  sold_30d: number;
  orders: {
    id: string;
    order_no: number;
    customer_name: string;
    status: OrderStatus;
    qty: number;
    created_at: string;
  }[];
  changes: {
    id: number;
    field:
      "stock_qty" | "price_paise" | "cost_paise" | "added" | "details" | "archived" | "restored";
    old_value: number | null;
    new_value: number | null;
    reason: string | null;
    note: string;
    order_id: string | null;
    order_no: number | null;
    created_at: string;
    actor: string;
  }[];
};
export type NewPart = {
  name: string;
  category: Category;
  price_paise: number;
  stock_qty: number;
  brand: string;
  unit: string;
  cost_paise: number | null;
  min_stock: number;
  location: string;
  notes: string;
  hsn: string | null;
  gst_rate: number | null;
  vehicles: string[];
  names: string[];
};
export type PartChange = Partial<Omit<NewPart, "names"> & { active: boolean }>;
export type MoveReason = "delivery" | "returned" | "damaged" | "lost" | "count";
export type ImportRow = {
  sku: string;
  name: string;
  category: Category;
  price_paise: number;
  stock_qty: number;
  brand?: string;
  min_stock?: number;
  location?: string;
};
export type ImportResult = {
  kind: "new" | "changed" | "same" | "problem";
  name: string;
  problem: string | null;
  changes: { field: string; old: string | number; new: string | number }[];
};
export type Customer = {
  channel: "web" | "whatsapp" | "shop";
  /** Only staff see it. */
  note: string;
  id: string;
  name: string;
  phone: string | null;
  language: "en" | "ta" | "hi";
  orders: number;
  spent_paise: number;
  owes_paise: number;
  last_order: string;
};
export type CustomerOrder = {
  id: string;
  order_no: number;
  status: OrderStatus;
  total_paise: number;
  created_at: string;
  items: string[] | null;
};
export type LineEdit = { line_id: string | null; part_id: string | null; qty: number | null };

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

const KEY = "parts-desk-chat";
export const isChatKey = (key: string | null) => key === KEY || key === null;
/** The answer belongs to a chat that this browser has left since. */
export const OTHER_CHAT = -1;

/** The server's own words about a box, such as a wrong phone number. The rest is for programmers. */
const reasons = (detail: unknown) =>
  (Array.isArray(detail) ? detail : [])
    .map((item: { msg?: string }) => item.msg?.match(/^Value error, (.*)/)?.[1])
    .filter(Boolean)
    .join(" ");

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  return (await reach(path, init)).json();
}

async function reach(path: string, init: RequestInit = {}): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers: { "Content-Type": "application/json", ...init.headers },
      signal: AbortSignal.timeout(90_000),
    });
  } catch {
    throw new ApiError("Couldn't reach the shop. Check your connection and try again.", 0);
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const detail =
      typeof body?.detail === "string"
        ? body.detail
        : response.status === 422
          ? reasons(body?.detail) ||
            "Something you entered is too long, too large or not allowed. Check it and try again."
          : null;
    throw new ApiError(
      detail ?? "The shop's server isn't answering. Try again in a minute.",
      response.status,
      body?.code,
    );
  }
  return response;
}

async function chat(path: string, init: RequestInit = {}): Promise<Response> {
  const key = localStorage.getItem(KEY);
  const left = () => localStorage.getItem(KEY) !== key;
  try {
    const answer = await reach(`/api/chat/${path}`, {
      ...init,
      headers: { ...init.headers, "X-Chat-Session": key ?? "" },
    });
    if (left()) throw new ApiError("You've signed out since.", OTHER_CHAT);
    return answer;
  } catch (error) {
    if (left()) throw new ApiError("You've signed out since.", OTHER_CHAT);
    if (error instanceof ApiError && error.status === 401) localStorage.removeItem(KEY);
    throw error;
  }
}

export const hasChat = () => localStorage.getItem(KEY) !== null;

export type SentCode = {
  id: string;
  phone: string;
  /** Seconds until another can be sent. */
  wait: number;
  /** Only in a demo that sends no texts. */
  shown_code: string | null;
};
export const askForCode = (phone: string, name: string) =>
  call<SentCode>("/api/chat/code", { method: "POST", body: JSON.stringify({ phone, name }) });
export const enterCode = async (id: string, code: string) => {
  const made = await call<{ session: string }>("/api/chat/session", {
    method: "POST",
    body: JSON.stringify({ id, code }),
  });
  localStorage.setItem(KEY, made.session);
};
export const leaveChat = async () => {
  await chat("session", { method: "DELETE" });
  localStorage.removeItem(KEY);
};
const talk = async (path: string, init?: RequestInit): Promise<Conversation> =>
  (await chat(path, init)).json();
export const readMessages = (after: number) => talk(`messages?after=${after}`);
export const sendMessage = (after: number, id: string, text: string) =>
  talk(`messages?after=${after}`, { method: "POST", body: JSON.stringify({ id, text }) });
export const sendMedia = (after: number, id: string, file: Blob) =>
  talk(`media/${id}?after=${after}`, {
    method: "POST",
    body: file,
    headers: { "Content-Type": file.type },
  });
export const cancelOwnOrder = (after: number, orderNo: number) =>
  talk(`orders/${orderNo}/cancel?after=${after}`, { method: "POST" });
export const loadOwnMedia = async (seq: number) => (await chat(`media/${seq}`)).blob();
/** What this shop can read, apart from typing. Asking also wakes a sleeping server. */
export const loadAbilities = () => call<{ voice: boolean; photos: boolean }>("/api/ready");
export const loadParts = () => call<{ parts: Part[] }>("/api/parts").then((found) => found.parts);

// The shop side. Staff are known by a cookie, which our server adds to each call.
const staff = async <T>(path: string, init: RequestInit): Promise<T> => {
  try {
    return await call<T>(`/api/staff/${path}`, init);
  } catch (error) {
    // The password was changed, the sign-in ran out, or the owner ended it.
    if (error instanceof ApiError && error.status === 401) {
      window.location.assign(
        `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`,
      );
    }
    throw error;
  }
};
const shop = <T>(path: string, method = "GET", body?: unknown) =>
  staff<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });

export type WhatsAppState = {
  missing: string[];
  /** Connected through the free test number, not a real one. */
  sandbox: boolean;
  replies: number;
  number: string | null;
  name: string | null;
  problem: string | null;
  last_message: string | null;
  failed: number;
};
export const loadCustomerMedia = async (seq: number) =>
  (await reach(`/api/staff/media/${seq}`)).blob();
export type Alert = {
  id: number;
  title: string;
  detail: string;
  link: string;
  started_at: string;
  ended_at: string | null;
};
export type Alerts = { now: Alert[]; over: Alert[]; topic: string | null };
export const loadAlerts = () => shop<Alerts>("alerts");
export const startPhoneAlerts = () => shop<{ topic: string }>("alerts/phone", "POST");
export const testAlert = () => shop<{ ok: true }>("alerts/test", "POST");
export const loadWhatsApp = () => shop<WhatsAppState>("whatsapp");
/** Which confirmed orders to list. */
export type Only = "all" | "to_give" | "on_way" | "unpaid" | "look" | "back";
export const loadQueue = (
  status: OrderStatus,
  search = "",
  page = 1,
  size = 20,
  only: Only = "all",
) =>
  shop<Queue>(
    `orders?${new URLSearchParams({ status, only, search, page: String(page), size: String(size) })}`,
  );
export const loadSummary = (days: Range) => shop<Summary>(`summary?days=${days}`);
export const loadPart = (id: string) => shop<PartDetail>(`parts/${id}`);
export const addPart = (part: NewPart) => shop<Part>("parts", "POST", part);
export const addPartName = (id: string, name: string) =>
  shop<PartDetail>(`parts/${id}/names`, "POST", { name });
export const removePartName = (id: string, nameId: number) =>
  shop<PartDetail>(`parts/${id}/names/${nameId}`, "DELETE");
export const updatePart = (id: string, change: PartChange) =>
  shop<Part>(`parts/${id}`, "PATCH", change);
export const loadShopParts = () => shop<{ parts: Part[] }>("parts").then((found) => found.parts);
export const moveStock = (id: string, reason: MoveReason, qty: number, note: string) =>
  shop<Part>(`parts/${id}/stock`, "POST", { reason, qty, note });
export const changeParts = (
  ids: string[],
  change: { price_percent?: number; min_stock?: number; active?: boolean },
) => shop<{ changed: number }>("parts/bulk", "POST", { ids, ...change });
export const importParts = (rows: ImportRow[], save: boolean) =>
  shop<{ rows: ImportResult[] }>("parts/import", "POST", { rows, save });
export const savePhoto = (id: string, photo: Blob) =>
  staff<Part>(`parts/${id}/photo`, {
    method: "PUT",
    body: photo,
    headers: { "Content-Type": photo.type },
  });
export const removePhoto = (id: string) => shop<Part>(`parts/${id}/photo`, "DELETE");
export const photoUrl = (part: Pick<Part, "id" | "image">, small: boolean) =>
  `/api/parts/${part.id}/photo?v=${part.image}${small ? "&small=true" : ""}`;
export const loadCustomers = (search: string, page: number, size: number, owes = false) =>
  shop<{ customers: Customer[]; total: number }>(
    `customers?${new URLSearchParams({ search: search.slice(0, 60), page: String(page), size: String(size), owes: String(owes) })}`,
  );
export const changeCustomer = (id: string, to: { name: string; phone: string; note: string }) =>
  shop<Pick<Customer, "id" | "name" | "phone" | "note">>(`customers/${id}`, "PATCH", to);
export const takeOrder = (order: {
  id: string;
  customer_id: string | null;
  name: string;
  phone: string;
  lines: { part_id: string; qty: number }[];
}) => shop<ShopOrder>("orders", "POST", order);
/** The page where the customer pays, and finds the bill afterwards. */
export const payPage = (order: ShopOrder) => `${CHAT_URL}/bill/${order.token}`;
/** Why the app can't write to them, or null when it can. */
export const cannotWrite = (order: ShopOrder) =>
  order.can_write
    ? null
    : order.channel === "shop"
      ? "This order was taken in person, so there is no chat."
      : "They last wrote over 24 hours ago, so WhatsApp won't deliver a message.";
export const loadCustomerOrders = (id: string) =>
  shop<{ orders: CustomerOrder[] }>(`customers/${id}`).then((found) => found.orders);
export const cancelOrder = (order: ShopOrder, reason: string) =>
  shop<ShopOrder>(`orders/${order.id}/cancel`, "POST", { version: order.version, reason });
export const loadOrder = (id: string) =>
  shop<{ order: ShopOrder; messages: ShopMessage[]; events: OrderEvent[] }>(`orders/${id}`);
const bill = <T>(token: string, action = "", method = "GET") =>
  call<T>(`/api/bill/${token}${action}`, { method });
export const loadPayPage = (token: string) => bill<PayPage>(token);
export const startPayment = (token: string) => bill<{ url: string }>(token, "/pay", "POST");
export const checkPayment = (token: string) => bill<PayPage>(token, "/check", "POST");
export const sayPaid = (token: string) => bill<PayPage>(token, "/said-paid", "POST");
export const saveOwnAddress = (token: string, to: SendTo) =>
  call<PayPage>(`/api/bill/${token}/send-to`, { method: "PUT", body: JSON.stringify(to) });
export const logoUrl = (version: string) => `/api/logo/${version}`;

export const loadBillSetup = () => shop<BillSetup>("billing");
export const saveBillSetup = (profile: Profile) => shop<BillSetup>("billing", "PUT", profile);
export const saveLogo = (file: Blob) =>
  staff<BillSetup>("billing/logo", {
    method: "PUT",
    body: file,
    headers: { "Content-Type": file.type },
  });
export const removeLogo = () => shop<BillSetup>("billing/logo", "DELETE");
export const loadLedger = (show: string, search: string, page: number, size: number) =>
  shop<Ledger>(
    `payments?${new URLSearchParams({ show, search, page: String(page), size: String(size) })}`,
  );
const orderStep = (step: string) => (order: ShopOrder) =>
  shop<ShopOrder>(`orders/${order.id}/${step}`, "POST");
/** Without an amount, everything that is left. Two people can't record the same money twice. */
export const markPaid = (order: ShopOrder, method: PayMethod, note: string, amount?: number) =>
  shop<ShopOrder>(`orders/${order.id}/paid`, "POST", {
    method,
    note,
    amount_paise: amount,
    due_paise: order.due_paise,
  });
export const sendPayLink = orderStep("remind");
export const readyToCollect = orderStep("ready");
export const handOver = orderStep("hand-over");
export type ParcelForm = {
  method: SendBy;
  carrier: string;
  tracking_no: string;
  tracking_url: string;
  vehicle_no: string;
  transporter_id: string;
  distance_km: number | null;
  eway_no: string;
  eway_by_carrier: boolean;
};
export const saveSendTo = (order: ShopOrder, to: SendTo) =>
  shop<ShopOrder>(`orders/${order.id}/send-to`, "PUT", to);
export const askAddress = orderStep("ask-address");
/** With `send`, the parts leave the shop now and the customer is told. */
export const saveParcel = (order: ShopOrder, parcel: ParcelForm, send: boolean) =>
  shop<ShopOrder>(`orders/${order.id}/shipment`, "PUT", { ...parcel, send });
export const parcelArrived = orderStep("delivered");
export const parcelCameBack = orderStep("came-back");
export const labelFile = (orderId: string) => `/api/staff/orders/${orderId}/label`;
export const ewayFile = (order: ShopOrder) =>
  shop<{ name: string; file: unknown }>(`orders/${order.id}/eway-file`, "POST");
/** `rate` is the usual GST in percent, where the code alone decides it. */
export type HsnCode = { code: string; text: string; rate: number | null };
export type HsnPart = {
  id: string;
  name: string;
  sku: string;
  /** What the bill prints: its own code, or the shop's usual one. */
  hsn: string;
  text: string;
  own: boolean;
  rate: number | null;
  usual_rate: number | null;
  problem: string | null;
  todo: "code" | "rate" | null;
  suggestion: HsnCode | null;
};
export type HsnCheck = { parts: HsnPart[]; usual: HsnCode; tax_mode: TaxMode };
/** Null goes back to the one in Bill setup. What is left out stays. */
export type HsnChange = { ids: string[]; hsn?: string | null; gst_rate?: number | null };
export const findHsn = (q: string) =>
  shop<{ codes: HsnCode[] }>(`hsn?${new URLSearchParams({ q: q.slice(0, 60) })}`).then(
    (found) => found.codes,
  );
export const checkHsn = () => shop<HsnCheck>("hsn/check");
/** `before` holds the changes that undo it. */
export const setHsnFor = (change: HsnChange) =>
  shop<{ changed: number; before: HsnChange[] }>("hsn", "POST", change);
export const makeBill = orderStep("bill");
export const keepOrder = orderStep("keep");
export const notPaid = orderStep("keep?not_paid=true");
export const giveBack = (order: ShopOrder, paymentId: string) =>
  shop<ShopOrder>(`orders/${order.id}/refund`, "POST", { payment_id: paymentId });
export const saveBillTo = (order: ShopOrder, to: BillTo) =>
  shop<ShopOrder>(`orders/${order.id}/bill-to`, "PUT", to);
export const hsnListFile = (month: string) => `/api/staff/bills/${month}/hsn.csv`;
export const billListFile = (month: string) => `/api/staff/bills/${month}.csv`;
export const billFile = (orderId: string, kind: "bill" | "credit") =>
  `/api/staff/orders/${orderId}/${kind}.pdf`;
export const loadBills = (
  search: string,
  kind: "all" | "bill" | "credit",
  month: string,
  page: number,
  size: number,
) =>
  shop<{ bills: SavedBill[]; total: number }>(
    `bills?${new URLSearchParams({ search, kind, month, page: String(page), size: String(size) })}`,
  );
export const writeToCustomer = (orderId: string, id: string, text: string) =>
  shop<ShopOrder>(`orders/${orderId}/message`, "POST", { id, text });
export const askAgain = (order: ShopOrder) =>
  shop<ShopOrder>(`orders/${order.id}/ask-again`, "POST");
export const takeOver = (order: ShopOrder) =>
  shop<ShopOrder>(`orders/${order.id}/take-over`, "POST", {
    version: order.version,
  });
export const saveLines = (order: ShopOrder, lines: LineEdit[]) =>
  shop<ShopOrder>(`orders/${order.id}/lines`, "PUT", { version: order.version, lines });
export const saveExtras = (order: ShopOrder, discount_paise: number, delivery_paise: number) =>
  shop<ShopOrder>(`orders/${order.id}/extras`, "PUT", {
    version: order.version,
    discount_paise,
    delivery_paise,
  });
export const draftOffer = (order: ShopOrder, lines: OfferLine[], note: string) =>
  shop<OfferDraft>(`orders/${order.id}/offer/draft`, "POST", {
    version: order.version,
    lines,
    note,
  });
export const sendOffer = (order: ShopOrder, lines: OfferLine[], note: string) =>
  shop<ShopOrder>(`orders/${order.id}/offer`, "POST", { version: order.version, lines, note });
/** What staff heard on the phone, or stop waiting for an answer. */
export const answerOffer = (order: ShopOrder, answer: "yes" | "wait" | "stop") =>
  shop<ShopOrder>(`orders/${order.id}/offer/answer`, "POST", { answer });
export const loadMe = () => shop<Me>("me");
export const changeMe = (name: string, login: string) => shop("me", "PUT", { name, login });
export const changePassword = (old: string, next: string) =>
  shop("password", "PUT", { old, new: next });
export const loadTeam = () => shop<{ people: Person[] }>("team").then((found) => found.people);
type PersonForm = Pick<Person, "name" | "role"> & { login: string };
export const addPerson = (person: PersonForm) => shop<NewPassword>("team", "POST", person);
export const changePerson = (id: string, change: Partial<PersonForm & { active: boolean }>) =>
  shop<Person>(`team/${id}`, "POST", change);
export const newPassword = (id: string) => shop<NewPassword>(`team/${id}`, "POST", {});
export const approveOrder = (order: ShopOrder) =>
  shop<ShopOrder>(`orders/${order.id}/approve`, "POST", { version: order.version });
export const declineOrder = (order: ShopOrder, reason: string) =>
  shop<ShopOrder>(`orders/${order.id}/reject`, "POST", { version: order.version, reason });
export const signIn = (login: string, password: string) =>
  call("/api/staff-session", { method: "POST", body: JSON.stringify({ login, password }) });
export const signOut = () => call("/api/staff-session", { method: "DELETE" });

const money = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});
/** Whole rupees stay short, and paise always have two digits. */
export const rupees = (paise: number) => {
  const amount = money.format(Math.abs(paise) / 100).replace(/\.(\d)$/, ".$10");
  return `${paise < 0 ? "-" : ""}₹${amount}`;
};

/** For a bill, where every amount shows its paise so the columns line up. */
export const exact = (paise: number) => {
  const text = rupees(paise);
  return text.includes(".") ? text : `${text}.00`;
};
/** 2 pieces, 1 set. Delivery has no unit. */
export const units = (qty: number, unit: string) =>
  unit ? `${qty} ${unit}${qty === 1 ? "" : "s"}` : String(qty);

/** What can still be promised: the shelf without parts kept for others. */
export const free = (part: { stock_qty: number | null; held?: number | null }) =>
  Math.max(0, (part.stock_qty ?? 0) - (part.held ?? 0));
export const inStock = (part: { stock_qty: number | null; held?: number | null }) => {
  if (!part.stock_qty) return "out of stock";
  return `${part.stock_qty} in stock${part.held ? `, ${part.held} kept for others` : ""}`;
};

const clock = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit" });
const day = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short" });
export const time = (iso: string) => clock.format(new Date(iso));
/** Time today, otherwise the date. */
export const when = (iso: string) => {
  const date = new Date(iso);
  return date.toDateString() === new Date().toDateString() ? clock.format(date) : day.format(date);
};
/** The day and the time, for something that ends then. */
export const until = (iso: string) => {
  const date = new Date(iso);
  const today = date.toDateString() === new Date().toDateString();
  return today ? `${clock.format(date)} today` : `${day.format(date)}, ${clock.format(date)}`;
};
