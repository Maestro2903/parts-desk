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
  staff: boolean;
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

export type Slip = {
  order_no: number;
  status: "collecting" | "awaiting_approval" | "confirmed" | "rejected" | "cancelled";
  created_at: string;
  lines: SlipLine[];
};

export type Conversation = {
  messages: ChatMessage[];
  orders: Record<string, Slip>;
  slip: Slip | null;
  phone: string | null;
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
  min_stock: number;
  /** Changes with the photo. Null when there is none. */
  image: string | null;
  active: boolean;
  /** Only sent to signed-in staff. */
  location?: string;
  notes?: string;
  cost_paise?: number | null;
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
  total_paise: number;
  created_at: string;
  items: string[] | null;
};

export type Queue = {
  orders: QueueOrder[];
  total: number;
  counts: Partial<Record<OrderStatus, number>>;
  /** Orders in any tab whose customer answered staff, until someone opens them. */
  replied: { id: string; customer_name: string }[];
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
  channel: "web" | "whatsapp";
  customer_phone: string | null;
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
};

export type ShopMessage = ChatMessage & { about_this_order: boolean; problem: string | null };
export type OrderEvent = {
  id: number;
  action: "submitted" | "flagged" | "edited" | "approved" | "rejected" | "cancelled" | "taken_over";
  actor: string;
  created_at: string;
  after: { reason?: string; total_paise?: number } | null;
};
export type Range = 7 | 14 | 30;
export type Summary = {
  totals: {
    waiting: number;
    needs_look: number;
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
  id: string;
  name: string;
  phone: string | null;
  language: "en" | "ta" | "hi";
  orders: number;
  spent_paise: number;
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
let starting: Promise<string> | null = null;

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
    const detail = typeof body?.detail === "string" ? body.detail : null;
    throw new ApiError(
      detail ?? "The shop's server isn't answering. Try again in a minute.",
      response.status,
      body?.code,
    );
  }
  return response;
}

function session(): Promise<string> {
  const saved = localStorage.getItem(KEY);
  if (saved) return Promise.resolve(saved);
  starting ??= call<{ session: string }>("/api/chat/session", { method: "POST" })
    .then((made) => {
      localStorage.setItem(KEY, made.session);
      return made.session;
    })
    .finally(() => {
      starting = null;
    });
  return starting;
}

async function chat(path: string, init: RequestInit = {}): Promise<Response> {
  const send = async () =>
    reach(`/api/chat/${path}`, {
      ...init,
      headers: { ...init.headers, "X-Chat-Session": await session() },
    });
  try {
    return await send();
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error;
    localStorage.removeItem(KEY);
    return send();
  }
}

export const hasChat = () => localStorage.getItem(KEY) !== null;
export const forgetChat = () => localStorage.removeItem(KEY);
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
export const savePhone = (after: number, phone: string) =>
  talk(`phone?after=${after}`, {
    method: "POST",
    body: JSON.stringify({ phone }),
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
    // The password was changed or the sign-in ran out.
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
export const loadQueue = (status: OrderStatus, search = "", page = 1, size = 20) =>
  shop<Queue>(
    `orders?${new URLSearchParams({ status, search, page: String(page), size: String(size) })}`,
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
export const loadCustomers = (search: string, page: number, size: number) =>
  shop<{ customers: Customer[]; total: number }>(
    `customers?${new URLSearchParams({ search, page: String(page), size: String(size) })}`,
  );
export const loadCustomerOrders = (id: string) =>
  shop<{ orders: CustomerOrder[] }>(`customers/${id}`).then((found) => found.orders);
export const cancelOrder = (order: ShopOrder, reason: string) =>
  shop<ShopOrder>(`orders/${order.id}/cancel`, "POST", { version: order.version, reason });
export const loadOrder = (id: string) =>
  shop<{ order: ShopOrder; messages: ShopMessage[]; events: OrderEvent[] }>(`orders/${id}`);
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
export const approveOrder = (order: ShopOrder) =>
  shop<ShopOrder>(`orders/${order.id}/approve`, "POST", { version: order.version });
export const declineOrder = (order: ShopOrder, reason: string) =>
  shop<ShopOrder>(`orders/${order.id}/reject`, "POST", { version: order.version, reason });
export const signIn = (password: string) =>
  call("/api/staff-session", { method: "POST", body: JSON.stringify({ password }) });
export const signOut = () => call("/api/staff-session", { method: "DELETE" });

const money = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});
export const rupees = (paise: number) => `₹${money.format(paise / 100)}`;

const clock = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit" });
const day = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short" });
export const time = (iso: string) => clock.format(new Date(iso));
/** Time today, otherwise the date. */
export const when = (iso: string) => {
  const date = new Date(iso);
  return date.toDateString() === new Date().toDateString() ? clock.format(date) : day.format(date);
};
