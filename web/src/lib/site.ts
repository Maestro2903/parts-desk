/** Where customers order. Any other address serves the staff side. */
export const CHAT_URL = process.env.NEXT_PUBLIC_CHAT_URL ?? "http://chat.localhost:4321";
export const CHAT_HOST = new URL(CHAT_URL).host;
export const STAFF_COOKIE = "parts-desk-login";
