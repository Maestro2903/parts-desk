export type ChatMessage = {
  seq: number;
  external_id: string;
  direction: "in" | "out";
  kind: "text" | "voice" | "image" | "question" | "confirmation";
  body: string;
  options: string[];
  status: string;
  created_at: string;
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

export type Conversation = { messages: ChatMessage[]; slip: Slip | null };

export type Part = {
  id: string;
  sku: string;
  name: string;
  brand: string;
  unit: string;
  price_paise: number;
  stock_qty: number;
};

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

const KEY = "parts-desk-chat";
let starting: Promise<string> | null = null;

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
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
    );
  }
  return response.json();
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

async function chat(after: number, body?: { id: string; text: string }): Promise<Conversation> {
  const send = async () =>
    call<Conversation>(`/api/chat/messages?after=${after}`, {
      method: body ? "POST" : "GET",
      body: body && JSON.stringify(body),
      headers: { "X-Chat-Session": await session() },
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
export const readMessages = (after: number) => chat(after);
export const sendMessage = (after: number, id: string, text: string) => chat(after, { id, text });
export const loadParts = () =>
  call<{ parts: Part[] }>("/api/parts?limit=200").then((found) => found.parts);

const money = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
export const rupees = (paise: number) => `₹${money.format(paise / 100)}`;
