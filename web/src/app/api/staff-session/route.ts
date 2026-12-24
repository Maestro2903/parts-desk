import { cookies } from "next/headers";
import { API_URL, backendHeaders } from "@/lib/backend";
import { STAFF_COOKIE } from "@/lib/site";

const WRONG = "That login ID or password isn't right.";

// Signs staff in. The cookie holds a key made for this sign-in, which page scripts can't read.
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const login = typeof body?.login === "string" ? body.login.trim() : "";
  const password = typeof body?.password === "string" ? body.password.trim() : "";
  if (!login || !password || login.length > 60 || password.length > 200) {
    return Response.json({ detail: WRONG }, { status: 401 });
  }
  let answer: Response;
  try {
    answer = await fetch(new URL("/api/staff/session", API_URL), {
      method: "POST",
      headers: { ...backendHeaders(request), "content-type": "application/json" },
      body: JSON.stringify({ login, password }),
      cache: "no-store",
      signal: AbortSignal.timeout(85_000),
    });
  } catch {
    return Response.json(
      { detail: "The shop's server isn't answering. Try again in a minute." },
      { status: 502 },
    );
  }
  const found = await answer.json().catch(() => null);
  if (!answer.ok || typeof found?.key !== "string") {
    const detail = typeof found?.detail === "string" ? found.detail : null;
    return Response.json(
      { detail: detail ?? "Couldn't sign in. Try again in a minute." },
      { status: answer.ok ? 502 : answer.status },
    );
  }
  (await cookies()).set(STAFF_COOKIE, found.key, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    // "lax", so a bookmark or a link from elsewhere still opens the shop signed in.
    sameSite: "lax",
    path: "/",
    maxAge: found.days * 24 * 3600,
  });
  return Response.json({ ok: true });
}

export async function DELETE(request: Request) {
  const jar = await cookies();
  const key = jar.get(STAFF_COOKIE)?.value;
  jar.set(STAFF_COOKIE, "", { path: "/", maxAge: 0 });
  if (key) {
    // End it on the server too, so a copied cookie is worth nothing.
    await fetch(new URL("/api/staff/session", API_URL), {
      method: "DELETE",
      headers: { ...backendHeaders(request), authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(8_000),
    }).catch(() => null);
  }
  return Response.json({ ok: true });
}
