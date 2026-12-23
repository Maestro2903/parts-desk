import { cookies } from "next/headers";
import { API_URL, backendHeaders, STAFF_COOKIE } from "@/lib/backend";

// Signs staff in. The password lives in a cookie that page scripts can't read.
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const password = typeof body?.password === "string" ? body.password.trim() : "";
  if (!password || password.length > 200 || !/^[\x21-\x7e]+$/.test(password)) {
    return Response.json({ detail: "That password isn't right." }, { status: 401 });
  }
  let answer: Response;
  try {
    answer = await fetch(new URL("/api/staff/me", API_URL), {
      headers: { ...backendHeaders(request), authorization: `Bearer ${password}` },
      cache: "no-store",
      signal: AbortSignal.timeout(85_000),
    });
  } catch {
    return Response.json(
      { detail: "The shop's server isn't answering. Try again in a minute." },
      { status: 502 },
    );
  }
  if (!answer.ok) {
    return Response.json({ detail: "That password isn't right." }, { status: 401 });
  }
  (await cookies()).set(STAFF_COOKIE, password, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/api",
    maxAge: 7 * 24 * 3600,
  });
  return Response.json({ ok: true });
}

export async function DELETE() {
  (await cookies()).set(STAFF_COOKIE, "", { path: "/api", maxAge: 0 });
  return Response.json({ ok: true });
}
