import "server-only";

export const API_URL = process.env.API_URL ?? "http://localhost:8000";
export const STAFF_COOKIE = "parts-desk-staff";

/** Headers every call to the backend needs. The secret never leaves the server. */
export function backendHeaders(request: Request): Record<string, string> {
  const secret = process.env.PROXY_SECRET;
  return {
    // Vercel sets x-real-ip itself and overwrites anything a visitor sends.
    "x-visitor-ip": request.headers.get("x-real-ip") ?? "unknown",
    ...(secret ? { "x-proxy-secret": secret } : {}),
  };
}
